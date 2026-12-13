import io
import json
import unittest
from unittest.mock import Mock

from docx import Document

from app.chat import stream_events
from app.media import extract_text


def frame(choice):
    return b"data: " + json.dumps({"choices": [choice]}, ensure_ascii=False).encode("utf-8")


class ChatBackendTests(unittest.TestCase):
    def test_length_completion_exposes_truncation(self):
        upstream = Mock()
        upstream.iter_lines.return_value = iter([frame({"delta": {"content": "部分正文"}, "finish_reason": "length"})])
        events = [json.loads(event[5:]) for event in stream_events(upstream, False)]
        self.assertEqual(events, [
            {"content": "部分正文"},
            {"done": True, "full_content": "部分正文", "full_reasoning": "", "truncated": True},
        ])
        upstream.close.assert_called_once()

    def test_provider_failure_retains_earlier_deltas(self):
        upstream = Mock()
        upstream.iter_lines.return_value = iter([frame({"delta": {"content": "部分正文"}}), b'data: {"error":"failed"}'])
        events = [json.loads(event[5:]) for event in stream_events(upstream, False)]
        self.assertEqual(events[0], {"content": "部分正文"})
        self.assertEqual(events[1], {"error": "AI 回复中断，请重新生成"})
        upstream.close.assert_called_once()

    def test_docx_table_text_keeps_its_document_position(self):
        doc = Document()
        doc.add_paragraph("观察计划")
        row = doc.add_table(rows=1, cols=2).rows[0]
        row.cells[0].text = "地点"
        row.cells[1].text = "鱼山"
        doc.add_paragraph("完成手记")
        source = io.BytesIO()
        doc.save(source)
        source.seek(0)
        self.assertEqual(extract_text(source, "docx"), "观察计划\n\n地点 | 鱼山\n\n完成手记")
