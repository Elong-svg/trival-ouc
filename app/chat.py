"""Validate chat requests and translate GLM streaming frames to the UI protocol."""
import json
import re

import requests
from flask import Blueprint, Response, current_app, jsonify, request

chat = Blueprint("chat", __name__)
DATA_IMAGE = re.compile(r"data:image/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/]+={0,2}", re.I)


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
        messages.append({"role": role, "content": content})
    if messages[-1]["role"] != "user":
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


def stream_events(upstream, thinking):
    answer, reasoning = [], []
    in_thought = False
    finished = False
    truncated = False
    try:
        for line in upstream.iter_lines():
            if not line.startswith(b"data:"):
                continue
            data = line[5:].strip()
            if data == b"[DONE]":
                finished = True
                break
            event = json.loads(data)
            if event.get("error"):
                raise ValueError("provider error")
            choices = event.get("choices")
            if not choices:
                continue
            choice = choices[0]
            delta = choice.get("delta") or {}
            thought, text = delta.get("reasoning_content"), delta.get("content")
            if thought and thinking and not answer:
                if not in_thought:
                    in_thought = True
                    yield _frame(thinking_start=True)
                reasoning.append(thought)
                yield _frame(reasoning=thought)
            if text:
                if in_thought:
                    in_thought = False
                    yield _frame(thinking_end=True)
                answer.append(text)
                yield _frame(content=text)
            finish_reason = choice.get("finish_reason")
            if finish_reason in ("stop", "length"):
                finished = True
                truncated = finish_reason == "length"
                break
            if finish_reason:
                raise ValueError("provider terminated response")
        content = "".join(answer)
        if not finished or not content.strip():
            raise ValueError("incomplete response")
        conclusion = {"truncated": True} if truncated else {}
        yield _frame(done=True, full_content=content, full_reasoning="".join(reasoning), **conclusion)
    except (requests.RequestException, ValueError, TypeError, AttributeError, KeyError, IndexError):
        yield _frame(error="AI 回复中断，请重新生成")
    finally:
        upstream.close()


@chat.post("/api/chat")
def respond():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get("enable_thinking", True), bool):
        return jsonify(error="聊天请求格式错误"), 400
    config = current_app.config
    messages = prepare_messages(data.get("messages"), config["KNOWLEDGE_BASE"])
    if not messages:
        return jsonify(error="请提供有效的提问内容"), 400
    if not config["API_KEY"]:
        return jsonify(error="服务器尚未配置 AI 服务"), 503

    thinking = data.get("enable_thinking", True)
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
