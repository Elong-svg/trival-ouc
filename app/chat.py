"""Validate chat requests and translate GLM streaming frames to the UI protocol."""
import json
import re
from time import monotonic

import requests
from flask import Blueprint, Response, current_app, jsonify, request

chat = Blueprint("chat", __name__)
DATA_IMAGE = re.compile(r"data:image/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/]+={0,2}", re.I)
THOUGHT_NAMES = ("think", "thinking", "reasoning", "analysis")
THOUGHT_TAGS = tuple(f"<{slash}{name}>" for name in THOUGHT_NAMES for slash in ("", "/"))
MARKUP = re.compile(r"<(/?)(think|thinking|reasoning|analysis)\s*>|`+|~{3,}", re.I)
PROSE_BREAK = re.compile(r"[。！？]+[”’」』]?|[.!?]+(?=\s)|\r?\n[ \t]*\r?\n")
PARAGRAPH_BREAK = re.compile(r"\r?\n[ \t]*\r?\n")
MARKDOWN_BLOCK = re.compile(r"(?m)^\s*(?:[#>|]|[-+*]\s|\d+[.、)]\s)")
PHRASE_LOOP = re.compile(r"([^\r\n。！？.!?]{2,80}?(?:\r?\n)?)\1{3}")
HAN_PAIR = re.compile(r"[\u3400-\u9fff]{2}")
DRAFT_OPENING = re.compile(
    r"^[\s#*]*(?:(?:嗯|好的?|Okay|Alright)[，。,.!\s]*)?"
    r"(?:用户(?:想让|希望|要求|让我|问的是|的(?:问题|需求)是)|我需要先(?:分析|理解|确认)用户|"
    r"(?:思考过程|内部分析|思维链|analysis|reasoning|thoughts?)\s*[:：]|"
    r"(?:we|i) need to (?:answer|respond|provide)|the user (?:wants|asks|is asking))", re.I)
ANSWER_GUIDANCE = (
    "优先遵守用户指定的篇幅和格式。只要求表格时直接给表格，不再逐行复述。"
    "先直接回答用户的核心问题，再补充必要的解释或步骤。检查用词，每个要点只讲一次，"
    "说完就结束。用户明确要求详解时可以展开。正文只给可以直接展示给用户的答案，"
    "不要写内部推理、草稿、自问自答或思考标签。"
)


def _valid_content(content):
    if isinstance(content, str):
        return bool(content.strip())
    if not isinstance(content, list) or not content:
        return False
    for part in content:
        if not isinstance(part, dict):
            return False
        if part.get("type") == "text":
            if not isinstance(part.get("text"), str) or not part["text"].strip():
                return False
        elif part.get("type") == "image_url":
            image = part.get("image_url")
            url = image.get("url") if isinstance(image, dict) else None
            if not isinstance(url, str) or not (url.startswith(("https://", "http://")) or DATA_IMAGE.fullmatch(url)):
                return False
        else:
            return False
    return True


def prepare_messages(raw, knowledge):
    if not isinstance(raw, list) or not raw:
        return None
    messages = []
    for i, item in enumerate(raw):
        if not isinstance(item, dict):
            return None
        role, content = item.get("role"), item.get("content")
        if role not in ("system", "user", "assistant") or not _valid_content(content):
            return None
        if role == "system" and i:
            return None
        if role != "user" and not isinstance(content, str):
            return None
        if role == "assistant":
            history = AnswerText()
            content = "".join(part for part, _ in history.feed(content, final=True))
            if history.unmatched_close or not content.strip():
                continue
        messages.append({"role": role, "content": content})
    if raw[-1]["role"] != "user":
        return None
    if knowledge:
        context = f"## 相关知识库参考\n{knowledge}\n\n请结合以上资料和用户的年龄段回答问题。"
        if messages[0]["role"] == "system":
            messages[0]["content"] += "\n\n" + context
        else:
            messages.insert(0, {"role": "system", "content": context})
    return messages


def _frame(**event):
    return "data: " + json.dumps(event, ensure_ascii=False) + "\n\n"


class AnswerText:
    """Filter provider thought tags while preserving Markdown code examples."""

    def __init__(self):
        self.pending = ""
        self.thoughts = []
        self.saw_thought = False
        self.unmatched_close = False
        self.fence = ""
        self.indent = ""
        self.backslashes = 0
        self.blank_before = True
        self.line_has_text = False
        self.indented_code = False

    def feed(self, text, final=False):
        text = self.pending + text
        self.pending = ""
        if not final:
            suffix = re.search(r"[`~]+\Z", text) or re.search(r"<[^<>]*\Z", text)
            if suffix:
                tail = suffix[0].rstrip().lower()
                if tail[0] in "`~" or any(tag.startswith(tail) for tag in THOUGHT_TAGS):
                    self.pending = suffix[0]
                    text = text[:suffix.start()]
        visible = []

        def append(part, code):
            if self.thoughts:
                return
            for line in part.splitlines(keepends=True):
                if self.blank_before and not self.line_has_text:
                    self.indented_code |= bool(re.match(r"^(?: {4}| {0,3}\t)", self.indent + line))
                visible.append((line, code or self.indented_code))
                self.line_has_text |= bool(line.strip())
                if line.endswith("\n"):
                    self.blank_before = not self.line_has_text or self.indented_code
                    self.line_has_text = False
                    self.indented_code = False
                self.indent = (self.indent + line).rsplit("\n", 1)[-1][-4:]
                trailing = len(line) - len(line.rstrip("\\"))
                self.backslashes = self.backslashes + trailing if trailing == len(line) else trailing

        at = 0
        while token := MARKUP.search(text, at):
            append(text[at:token.start()], bool(self.fence))
            at = token.end()
            value = token[0]
            if token[2] and not self.fence and not self.indented_code:
                if token[1]:
                    if self.thoughts and self.thoughts[-1] == token[2].lower():
                        self.thoughts.pop()
                    elif not self.thoughts:
                        self.unmatched_close = True
                else:
                    self.thoughts.append(token[2].lower())
                    self.saw_thought = True
                continue
            if self.thoughts:
                continue

            line_start = len(self.indent) < 4 and not self.indent.strip(" ")
            if line_start and len(value) >= 3 and not token[2]:
                line, newline, _ = text[at:].partition("\n")
                closing = self.fence and value.startswith(self.fence) and not line.strip()
                opening = not self.fence and (value[0] == "~" or "`" not in line)
                if closing or opening:
                    if not final and not newline:
                        self.pending = text[token.start():] + self.pending
                        return visible
                    at += len(line) + len(newline)
                    append(text[token.start():at], True)
                    self.fence = "" if closing else value
                    continue
            if not self.fence and not self.indented_code and value[0] == "`" and self.backslashes % 2 == 0:
                # Treat backticks as code only once a matching delimiter is present.
                block = PARAGRAPH_BREAK.search(text, at)
                end = block.start() if block else len(text)
                closing = re.search(r"(?<!`)" + value + r"(?!`)", text[at:end])
                if closing:
                    at += closing.end()
                    append(text[token.start():at], True)
                    continue
                if not final and not block:
                    self.pending = text[token.start():] + self.pending
                    return visible
            append(value, bool(self.fence))
        append(text[at:], bool(self.fence))
        return visible


class Reply:
    """Stop exact loops in consecutive prose while keeping formatted examples."""

    def __init__(self):
        self.content = ""
        self.pending = ""
        self.sent = 0
        self.recent = []
        self.repeated = False

    def append(self, text, code=False, final=False):
        if self.repeated:
            return ""
        self.pending += text
        if code:
            new = self.pending[self.sent:]
            self.pending = ""
            self.sent = 0
            self.recent.clear()
        else:
            start = 0
            units = []
            for match in PROSE_BREAK.finditer(self.pending):
                end = match.end()
                part = self.pending[start:end]
                if part.strip():
                    units.append((start, self._key(part)))
                start = end
            suffix = self.pending[start:]
            if final and suffix.strip():
                units.append((start, self._key(suffix)))
                start = len(self.pending)
                suffix = ""
            keys = [key for _, key in units]
            for index, (offset, key) in enumerate(units):
                decision = self._loop(keys[index:index + 3], suffix, final)
                if decision is not None:
                    self.repeated = decision
                    start = end = offset
                    break
                self.recent = (self.recent + [key])[-6:] if key else []
            else:
                decision = self._loop([], suffix, final) if suffix.strip() else None
                end = start if decision is False else len(self.pending)
            # A stuck stream can repeat a phrase indefinitely without a sentence break.
            # Scan only the new span plus enough preceding text for four copies.
            for loop in PHRASE_LOOP.finditer(self.pending, max(0, self.sent - 4 * 82), end):
                if MARKDOWN_BLOCK.search(self.pending, 0, loop.end()):
                    break
                if not HAN_PAIR.search(loop[1]) and len({c for c in loop[1] if c.isalpha()}) < 3:
                    continue
                self.repeated = True
                end = loop.end()
                break
            new = self.pending[self.sent:end]
            self.pending = self.pending[start:]
            self.sent = max(0, end - start)
        self.content += new
        return new

    def _loop(self, keys, suffix, final):
        patterns = []
        if self.recent and len(self.recent[-1]) >= 28:
            patterns.append(self.recent[-1:])
        for size in (1, 2, 3):
            pattern = self.recent[-size:]
            if len(self.recent) >= 2 * size and self.recent[-2 * size:] == pattern * 2 and all(
                HAN_PAIR.search(unit) or len({char for char in unit if char.isalnum()}) >= 3 for unit in pattern
            ):
                patterns.append(pattern)
        trailing_key = self._key(suffix)
        for pattern in patterns:
            complete = min(len(pattern), len(keys))
            if keys[:complete] != pattern[:complete]:
                continue
            if complete == len(pattern):
                return True
            if not final and (not suffix.strip() or trailing_key and pattern[complete].startswith(trailing_key)):
                return False
        return None

    @staticmethod
    def _key(text):
        return "" if MARKDOWN_BLOCK.search(text) else text.strip()


def _provider_events(upstream):
    content_type = getattr(upstream, "headers", {}).get("Content-Type", "")
    if isinstance(content_type, str) and content_type.split(";", 1)[0].strip().lower() == "application/json":
        event = upstream.json()
        if not isinstance(event, dict):
            raise ValueError("invalid provider response")
        yield event
        yield None
        return
    pending = []
    seen = set()
    event_id = b""
    for line in upstream.iter_lines(chunk_size=128):
        line = line.rstrip(b"\r")
        if line.startswith(b"id:"):
            event_id = line[3:].strip()
            continue
        if line.startswith(b"data:"):
            pending.append(line[5:].lstrip(b" "))
        elif line or not pending:
            continue
        data = b"\n".join(pending)
        if data.strip() == b"[DONE]":
            yield None
            return
        try:
            value = json.loads(data)
        except (ValueError, UnicodeDecodeError):
            # A split CRLF can look like a blank line to requests.iter_lines.
            # An unfinished JSON value stays private until it parses or EOF fails.
            continue
        if not isinstance(value, dict):
            raise ValueError("invalid provider event")
        pending.clear()
        key = (event_id, data)
        if event_id and key in seen:
            event_id = b""
            continue
        if event_id:
            seen.add(key)
            event_id = b""
        yield value
    if pending:
        raise ValueError("invalid provider event")


def stream_events(upstream, thinking):
    filtered = AnswerText()
    reply = Reply()
    check_boundary = None
    raw = ""
    in_thought = False
    finished = False
    truncated = False
    last_send = monotonic()
    try:
        for event in _provider_events(upstream):
            if event is None:
                finished = True
                break
            if event.get("error"):
                raise ValueError("provider error")
            choices = event.get("choices")
            if not choices:
                continue
            if check_boundary is None:
                # Gate only identified native streams. Plain compatible deltas may
                # never send reasoning or a terminal frame before disconnection.
                check_boundary = str(event.get("model", "")).lower().startswith("glm-4.1v-thinking")
            choice = choices[0]
            delta = choice.get("delta") or {}
            message = choice.get("message") or {}
            text = delta.get("content")
            snapshot = message.get("content")
            if isinstance(snapshot, str):
                if not snapshot.startswith(raw):
                    raise ValueError("inconsistent provider snapshot")
                text = snapshot[len(raw):]
            elif text is not None and not isinstance(text, str):
                raise ValueError("invalid answer content")
            raw += text or ""
            parts = filtered.feed(text or "")
            thought = filtered.saw_thought or any(delta.get(name) or message.get(name) for name in (
                "reasoning_content", "reasoning", "thinking", "analysis"
            ))
            # The native thinking model usually sends a separate reasoning channel,
            # even in normal mode. Hold a channel-less reply until it can be checked.
            if thought and not reply.content:
                check_boundary = False
            if thinking and thought and not in_thought and not reply.content.strip():
                in_thought = True
                yield _frame(thinking_start=True)
            content = "".join(reply.append(part, code) for part, code in parts)
            if content and not check_boundary:
                if in_thought and content.strip():
                    in_thought = False
                    yield _frame(thinking_end=True)
                yield _frame(content=content)
                last_send = monotonic()
            elif monotonic() - last_send >= 3:
                # Keep the socket active while the provider sends only hidden or replayed text.
                yield ": keep-alive\n\n"
                last_send = monotonic()
            if reply.repeated:
                finished = True
                break
            finish_reason = choice.get("finish_reason")
            if finish_reason in ("stop", "length"):
                finished = True
                truncated = finish_reason == "length"
                break
            if finish_reason:
                raise ValueError("provider terminated response")
        if not finished:
            raise ValueError("incomplete response")
        tail = "".join(reply.append(part, code) for part, code in filtered.feed("", final=True))
        tail += reply.append("", final=True)
        if not reply.content.strip():
            raise ValueError("empty response")
        if check_boundary:
            if filtered.unmatched_close or DRAFT_OPENING.match(reply.content):
                raise ValueError("ambiguous reasoning boundary")
            tail = reply.content
        conclusion = {"truncated": True} if truncated else {}
        if reply.repeated:
            conclusion["repeated"] = True
        terminal = _frame(done=True, full_content=reply.content, **conclusion)
    except (requests.RequestException, ValueError, TypeError, AttributeError, KeyError, IndexError):
        tail = ""
        terminal = _frame(error="AI 回复中断，请重新生成")
    finally:
        upstream.close()
    if tail:
        if in_thought and tail.strip():
            yield _frame(thinking_end=True)
        yield _frame(content=tail)
    yield terminal


@chat.post("/api/chat")
def respond():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get("enable_thinking", False), bool):
        return jsonify(error="聊天请求格式错误"), 400
    config = current_app.config
    messages = prepare_messages(data.get("messages"), config["KNOWLEDGE_BASE"])
    if not messages:
        return jsonify(error="请提供有效的提问内容"), 400
    if not config["API_KEY"]:
        return jsonify(error="服务器尚未配置 AI 服务"), 503

    if messages[0]["role"] == "system":
        messages[0]["content"] += "\n\n" + ANSWER_GUIDANCE
    else:
        messages.insert(0, {"role": "system", "content": ANSWER_GUIDANCE})
    thinking = data.get("enable_thinking", False)
    payload = {
        "model": config["API_MODEL"], "messages": messages, "stream": True,
        "temperature": 0.7, "max_tokens": 3000, "top_p": 0.8,
        "thinking": {"type": "enabled" if thinking else "disabled"},
    }
    try:
        upstream = requests.post(
            config["API_BASE_URL"], json=payload, stream=True, timeout=(10, 60),
            headers={"Authorization": "Bearer " + config["API_KEY"]},
        )
    except requests.Timeout:
        return jsonify(error="AI 服务响应超时，请稍后重试"), 504
    except requests.RequestException:
        return jsonify(error="无法连接 AI 服务"), 502

    if upstream.status_code != 200:
        upstream.close()
        if upstream.status_code == 429:
            return jsonify(error="请求过于频繁，请稍后再试"), 429
        return jsonify(error="AI 服务暂时不可用"), 502

    return Response(stream_events(upstream, thinking), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
