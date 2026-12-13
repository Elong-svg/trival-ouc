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
        response = self.client.post("/api/chat", json={"messages": messages})
        self.assertEqual(response.mimetype, "text/event-stream")
        self.assertEqual(frames(response), [{"thinking_start": True}, {"reasoning": "分析"},
                                           {"thinking_end": True}, {"content": "导游"},
                                           {"done": True, "full_content": "导游", "full_reasoning": "分析"}])
        sent = self.post.call_args.kwargs["json"]["messages"]
        self.assertEqual(sent[0]["content"].count("## 相关知识库参考"), 1)
        self.assertNotIn("files", sent[-1])
        self.upstream.close.assert_called_once()

    def test_disable_thinking_retains_simultaneous_answer(self):
        self.upstream.iter_lines.return_value = [delta(reasoning_content="分析", content="正文"), b"data: [DONE]"]
        events = frames(self.client.post("/api/chat", json={**QUESTION, "enable_thinking": False}))
        self.assertEqual(events, [{"content": "正文"}, {"done": True, "full_content": "正文", "full_reasoning": ""}])

    def test_incomplete_response(self):
        self.upstream.iter_lines.return_value = [delta(content="部分")]
        events = frames(self.client.post("/api/chat", json=QUESTION))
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
