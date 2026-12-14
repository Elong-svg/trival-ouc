import io
import json
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import requests
from docx import Document

from app import create_app

ROOT = Path(__file__).resolve().parents[1]
QUESTION = {"messages": [{"role": "user", "content": "鱼山"}]}


def delta(**fields):
    return b"data: " + json.dumps({"choices": [{"delta": fields}]}).encode()


def native_delta(**fields):
    return b"data: " + json.dumps({"model": "glm-4.1v-thinking-flash", "choices": [{"delta": fields}]}).encode()


def frames(response):
    return [json.loads(line[5:]) for line in response.data.splitlines() if line]


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.app = create_app({"TESTING": True, "API_KEY": "test-only", "AMAP_WEB_KEY": "map"})
        self.client = self.app.test_client()
        provider = patch("app.chat.requests.post")
        self.post = provider.start()
        self.addCleanup(provider.stop)
        self.upstream = Mock(status_code=200)
        self.post.return_value = self.upstream

    def test_pages_and_health(self):
        for path in ("/", "/map.html", "/map-tour.html", "/resources.html", "/contact.html"):
            with self.client.get(path) as response:
                self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get("/api/map-config").json, {"key": "map"})
        self.assertTrue(self.client.get("/api/health").json["has_api_key"])
        self.assertTrue(self.client.get("/api/missing").is_json)
        self.assertEqual(self.client.get("/js/missing.js").status_code, 404)
        self.assertEqual(self.client.get("/debug.html").status_code, 404)

    def test_validation_before_knowledge(self):
        for messages in ([], None, [None], [{"role": "system", "content": "x"}],
                         [{"role": "user", "content": " "}], [{"role": "user", "content": [{}]}]):
            self.assertEqual(self.client.post("/api/chat", json={"messages": messages}).status_code, 400)
        self.assertEqual(self.client.post("/api/chat", data="{", content_type="application/json").status_code, 400)
        self.app.config["API_KEY"] = None
        self.assertEqual(self.client.post("/api/chat", json=QUESTION).status_code, 503)
        self.post.assert_not_called()

    def test_multimodal_and_thinking(self):
        self.upstream.iter_lines.return_value = [delta(reasoning_content="分析", content="导游"), b"data:[DONE]"]
        messages = [{"role": "system", "content": "助手"},
                    {"role": "user", "content": [{"type": "image_url", "image_url": {"url": "data:image/png;base64,YQ=="}}],
                     "files": ["local"]}]
        response = self.client.post("/api/chat", json={"messages": messages, "enable_thinking": True})
        self.assertEqual(response.mimetype, "text/event-stream")
        self.assertEqual(frames(response), [{"thinking_start": True},
                                           {"thinking_end": True}, {"content": "导游"},
                                           {"done": True, "full_content": "导游"}])
        sent = self.post.call_args.kwargs["json"]["messages"]
        self.assertEqual(sent[0]["content"].count("## 相关知识库参考"), 1)
        self.assertNotIn("files", sent[-1])
        self.assertEqual(self.post.call_args.kwargs["json"]["thinking"], {"type": "enabled"})
        self.upstream.close.assert_called_once()

    def test_disable_thinking_retains_simultaneous_answer(self):
        self.upstream.iter_lines.return_value = [delta(reasoning_content="分析", content="正文"), b"data: [DONE]"]
        events = frames(self.client.post("/api/chat", json=QUESTION))
        self.assertEqual(events, [{"content": "正文"}, {"done": True, "full_content": "正文"}])
        self.assertEqual(self.post.call_args.kwargs["json"]["thinking"], {"type": "disabled"})

    def test_native_thinking_model_does_not_publish_an_unseparated_draft(self):
        self.app.config['API_MODEL'] = 'glm-4.1v-thinking-flash'
        for body in ('好的，用户想让我用一句话介绍校园。我需要先组织一下内容。',
                     'We need to answer the user in Chinese. Draft the response.',
                     '未标出开头的草稿</think>公开回答。'):
            with self.subTest(body=body):
                self.upstream.iter_lines.return_value = [*(native_delta(content=c) for c in body), b'data: [DONE]']
                events = frames(self.client.post('/api/chat', json=QUESTION))
                self.assertFalse(any('content' in ev or 'full_content' in ev for ev in events))
                self.assertIn('error', events[-1])

    def test_plain_campus_answer_and_code_examples_are_kept(self):
        self.app.config['API_MODEL'] = 'glm-4.1v-thinking-flash'
        body = '鱼山校区有独特的红瓦建筑。用 `</think>` 举例。'
        self.upstream.iter_lines.return_value = [*(native_delta(content=c) for c in body), b'data: [DONE]']
        events = frames(self.client.post('/api/chat', json=QUESTION))
        self.assertEqual(''.join(e.get('content', '') for e in events), body)
        self.assertEqual(events[-1]['full_content'], body)

    def test_answer_streams_immediately_after_a_separate_reasoning_field(self):
        self.app.config['API_MODEL'] = 'glm-4.1v-thinking-flash'
        self.upstream.iter_lines.return_value = [
            native_delta(reasoning_content='独立字段'), native_delta(content='鱼山'), native_delta(content='校区。'), b'data: [DONE]']
        events = frames(self.client.post('/api/chat', json=QUESTION))
        self.assertEqual(events[:2], [{'content':'鱼山'}, {'content':'校区。'}])

    def test_nonstreaming_provider_response_uses_same_thought_filter(self):
        self.upstream.headers = {"Content-Type": "application/json; charset=utf-8"}
        self.upstream.json.return_value = {"choices": [{
            "message": {"reasoning_content": "私密字段", "content": "<thinking>私密标签</thinking>正文"},
            "finish_reason": "length",
        }]}
        response = self.client.post("/api/chat", json={**QUESTION, "enable_thinking": True})
        self.assertEqual(frames(response), [{"thinking_start": True}, {"thinking_end": True},
                                           {"content": "正文"}, {"done": True, "full_content": "正文", "truncated": True}])
        self.upstream.iter_lines.assert_not_called()
        self.upstream.close.assert_called_once()

    def test_history_sent_to_provider_excludes_old_thoughts(self):
        self.upstream.iter_lines.return_value = [delta(content="正文"), b"data: [DONE]"]
        messages = [
            {"role": "user", "content": "上次提问"},
            {"role": "assistant", "reasoning_content": "私密字段", "content": "<think>私密标签</think>上次正文。`<think>`"},
            {"role": "assistant", "content": "<analysis>仅私密分析</analysis>"},
            {"role": "assistant", "content": "来源不明的旧稿</analysis>不向后传递"},
            {"role": "user", "content": "再问"},
        ]
        self.assertEqual(self.client.post("/api/chat", json={"messages": messages}).status_code, 200)
        sent = self.post.call_args.kwargs["json"]["messages"]
        self.assertEqual(sent[1:], [messages[0], {"role": "assistant", "content": "上次正文。`<think>`"}, messages[-1]])

    def test_incomplete_response(self):
        self.upstream.iter_lines.return_value = [delta(content="部分")]
        events = frames(self.client.post("/api/chat", json=QUESTION))
        self.assertEqual(events[0], {"content": "部分"})
        self.assertIn("error", events[-1])
        self.upstream.close.assert_called_once()

    def test_client_disconnect(self):
        self.upstream.iter_lines.return_value = [delta(content="部分"), b"data: [DONE]"]
        response = self.client.post("/api/chat", json=QUESTION, buffered=False)
        response.close()
        self.upstream.close.assert_called_once()

    def test_provider_errors(self):
        self.upstream.status_code = 429
        self.assertEqual(self.client.post("/api/chat", json=QUESTION).status_code, 429)
        self.upstream.close.assert_called_once()
        self.post.side_effect = requests.Timeout()
        self.assertEqual(self.client.post("/api/chat", json=QUESTION).status_code, 504)

    def upload(self, name, data):
        return self.client.post("/api/upload", data={"file": (io.BytesIO(data), name)})

    def test_text_and_errors(self):
        result = self.upload("鱼山.MD", ("海" * 11000).encode()).json
        self.assertEqual(result["content"].count("海"), 10000)
        self.assertEqual(result["filename"], "鱼山.MD")
        self.assertEqual(self.upload("a.txt", b"test").json["content"], "test")
        self.assertEqual(self.upload("a.docx", b"bad").status_code, 422)
        self.assertEqual(self.upload("a.exe", b"x").status_code, 400)
        self.app.config["MAX_CONTENT_LENGTH"] = 1024
        result = self.upload("a.txt", b"x" * 2048)
        self.assertTrue(result.is_json)
        self.assertEqual(result.status_code, 413)

    def test_docx(self):
        doc = Document()
        doc.add_paragraph("海洋大学")
        data = io.BytesIO()
        doc.save(data)
        self.assertEqual(self.upload("学校.docx", data.getvalue()).json["content"], "海洋大学")

    def test_real_pdf(self):
        data = (ROOT / "static/pdfs/景点演讲稿.pdf").read_bytes()
        result = self.upload("演讲稿.pdf", data)
        self.assertEqual(result.status_code, 200)
        self.assertGreater(result.json["length"], 100)

    def test_tts(self):
        with patch("app.media.synthesize", return_value=b"audio"):
            self.assertEqual(self.client.post("/api/tts", json={"text": "x"}).data, b"audio")
            self.assertEqual(self.client.post("/api/tts", json={"text": " "}).status_code, 400)
