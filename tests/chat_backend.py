import io
import json
import unittest
from unittest.mock import Mock

import requests
from docx import Document

from app.chat import stream_events
from app.media import extract_text


def frame(choice):
    return b"data: " + json.dumps({"choices": [choice]}, ensure_ascii=False).encode("utf-8")


def answer(text):
    return frame({"delta": {"content": text}})


class ChatBackendTests(unittest.TestCase):
    def events(self, lines, thinking=False):
        upstream = Mock()
        upstream.iter_lines.return_value = iter(lines)
        events = [json.loads(event[5:]) for event in stream_events(upstream, thinking)]
        upstream.close.assert_called_once()
        return events

    def test_split_inline_and_structured_thought_never_becomes_answer(self):
        lines = [frame({"delta": {"reasoning_content": "内部分析一"}}), answer("<th"),
                 answer("ink>内部分析二</thi"), answer("nk>答案。`<thi"),
                 answer("nk>` 是代码示例。\n\n```xml\n<ana"),
                 answer("lysis>示例</analysis>\n```"), b"data: [DONE]"]
        expected = "答案。`<think>` 是代码示例。\n\n```xml\n<analysis>示例</analysis>\n```"
        for thinking in (False, True):
            events = self.events(lines, thinking)
            self.assertNotIn("内部分析", str(events))
            self.assertEqual(''.join(event.get('content', '') for event in events), expected)
            self.assertEqual(events[-1], {"done": True, "full_content": expected})
            self.assertEqual(sum(bool(event.get('thinking_start')) for event in events), int(thinking))
            self.assertEqual(sum(bool(event.get('thinking_end')) for event in events), int(thinking))

    def test_explicit_provider_snapshot_and_distinct_deltas(self):
        prefix = "鱼山校园旧建筑的石墙保存了不同时期市区建筑材料的线索"
        lines = [answer(prefix), answer(prefix + "，可以从纹理入手观察"),
                 frame({"message": {"content": prefix * 2 + "，可以从纹理入手观察。"}, "finish_reason": "stop"})]
        expected = prefix * 2 + "，可以从纹理入手观察。"
        events = self.events(lines)
        self.assertEqual(''.join(event.get('content', '') for event in events), expected)
        self.assertEqual(events[-1], {"done": True, "full_content": expected})
        events = self.events([answer("看"), answer("看"), answer("海鸥。"), b"data: [DONE]"])
        self.assertEqual(events[-1]['full_content'], '看看海鸥。')

    def test_identified_sse_replay_and_multiline_data(self):
        event = answer("独立分片。")
        events = self.events([b"id: 1\r", event + b"\r", b"\r", b"id: 1", event, b"",
                              b'data: {"choices": [', 'data: {"delta":{"content":"多行 JSON。"}}]}'.encode(),
                              b"", b"data: [DONE]"])
        self.assertEqual(events[-1]['full_content'], '独立分片。多行 JSON。')

    def test_provider_bytes_split_at_utf8_and_crlf_boundaries(self):
        upstream = requests.Response()
        upstream.close = Mock()
        wire = ('data: {"choices":[\r\n'
                'data: {"delta":{"content":"海鸥观察"}}]}\r\n\r\n'
                'data: [DONE]\r\n\r\n').encode()
        upstream.iter_content = lambda **kwargs: (bytes([byte]) for byte in wire)
        events = [json.loads(event[5:]) for event in stream_events(upstream, False)]
        self.assertEqual(events, [{"content": "海鸥观察"}, {"done": True, "full_content": "海鸥观察"}])
        upstream.close.assert_called_once()

    def test_thought_and_code_tokens_with_every_character_split(self):
        raw = ('前文与 x<threshold。\n\n`<thinking>` 是代码，\\` 是转义。'
               '<think>内部 ``` 片段</think>公开。\n\n'
               '~~~~xml\n<analysis>示例</analysis>\n~~~ 不是结束\n'
               '~~~~~\n<analysis>第二段内部</analysis>答案。\n\n'
               '    <reasoning>缩进示例</reasoning>\n    <think>第二行示例</think>\n\n结束。')
        expected = raw.replace('<think>内部 ``` 片段</think>', '').replace('<analysis>第二段内部</analysis>', '')
        for chunks in ([raw], list(raw)):
            events = self.events([*(answer(piece) for piece in chunks), b"data: [DONE]"])
            self.assertEqual(''.join(event.get('content', '') for event in events), expected)
            self.assertEqual(events[-1]['full_content'], expected)

    def test_unmatched_backtick_does_not_admit_tagged_thought(self):
        raw = '未配对的 ` 标记 <think>不公开</think>公开。'
        events = self.events([answer(raw), b"data: [DONE]"])
        self.assertEqual(events[-1]['full_content'], '未配对的 ` 标记 公开。')

    def test_repeated_code_list_items_and_nonadjacent_prose_are_preserved(self):
        unit = "先沿着鱼山校区的石阶查看两侧不同颜色的石材，再记录每块石材的纹理和风化状态。"
        raw = f"{unit}换个场景。{unit}\n\n- {unit}\n- {unit}\n\n```txt\n{unit}\n{unit}\n```"
        events = self.events([*(answer(piece) for piece in raw), b"data: [DONE]"])
        self.assertEqual(events[-1], {"done": True, "full_content": raw})

    def test_repeated_paragraph_closes_upstream_before_done_is_sent(self):
        paragraph = "先沿着鱼山校区的石阶查看两侧不同颜色的石材，再记录每块石材的纹理和风化状态。"
        upstream = Mock()

        def lines():
            yield answer(paragraph + '\n\n')
            yield answer(paragraph[:9])
            yield answer(paragraph[9:] + '\n\n')
            self.fail('read a loop tail after detecting a repeated paragraph')

        upstream.iter_lines.return_value = lines()
        events = stream_events(upstream, False)
        self.assertEqual(json.loads(next(events)[5:])['content'].strip(), paragraph)
        result = json.loads(next(events)[5:])
        upstream.close.assert_called_once()
        self.assertEqual(result, {"done": True, "full_content": paragraph + '\n\n', "repeated": True})

    def test_short_sentence_and_two_or_three_sentence_cycles_stop_at_third_pass(self):
        for cycle in ('是的。', '可以。好的。', '看海鸥。', '看海鸥飞过。记下它的叫声。', '看海鸥飞过。记下它的叫声。画下翅膀形状。'):
            with self.subTest(cycle=cycle):
                raw = cycle * 3
                events = self.events([*(answer(piece) for piece in raw), b"data: [DONE]"])
                expected = cycle * 2
                self.assertEqual(''.join(event.get('content', '') for event in events), expected)
                self.assertEqual(events[-1], {"done": True, "full_content": expected, "repeated": True})

    def test_two_short_cycles_and_related_continuation_remain_visible(self):
        raw = '看海鸥飞过。记下它的叫声。看海鸥飞过。记下它的叫声。看海鸥飞过。它这次飞向东边。'
        events = self.events([*(answer(piece) for piece in raw), b"data: [DONE]"])
        self.assertEqual(events[-1], {"done": True, "full_content": raw})

    def test_runaway_phrases_without_sentence_breaks_stop_across_chunks(self):
        for phrase in ('扩张', '扩张，', '下一站是海洋生物博物馆，', '先看形状再看颜色', '请稍等\n'):
            raw = '出发前，' + phrase * 20
            for size in (1, 7, len(raw)):
                with self.subTest(phrase=phrase, size=size):
                    events = self.events([answer(raw[i:i+size]) for i in range(0, len(raw), size)])
                    result = events[-1]
                    self.assertTrue(result.get('repeated'))
                    self.assertEqual(''.join(e.get('content','') for e in events), result['full_content'])
                    self.assertLessEqual(len(result['full_content']), 4 + 8 * len(phrase))

    def test_natural_reduplication_and_science_examples_are_preserved(self):
        raw = '看看海星的管足，研究研究它如何移动。慢慢来。慢慢来。\n\nDNA 片段 ATATATATATATATAT。\n\n`扩张扩张扩张扩张扩张`'
        events = self.events([*(answer(c) for c in raw), b'data: [DONE]'])
        self.assertEqual(events[-1], {"done": True, "full_content": raw})

    def test_formatted_or_deliberate_repetition_is_preserved(self):
        phrase = '注意观察潮汐，'
        raw = phrase * 3 + '请记住。\n\n' + ('- ' + phrase + '\n') * 8 + '\n' + '`' + phrase * 8 + '`'
        events = self.events([*(answer(c) for c in raw), b'data: [DONE]'])
        self.assertEqual(events[-1], {"done": True, "full_content": raw})

    def test_unclosed_explicit_thought_is_never_emitted_even_on_provider_error(self):
        events = self.events([answer("<THINK>私密分析内容"), answer("绝不能出现在页面"), b"data: [DONE]"], True)
        self.assertEqual(events, [{"thinking_start": True}, {"error": "AI 回复中断，请重新生成"}])

    def test_length_completion_exposes_truncation(self):
        upstream = Mock()
        upstream.iter_lines.return_value = iter([frame({"delta": {"content": "部分正文"}, "finish_reason": "length"})])
        events = [json.loads(event[5:]) for event in stream_events(upstream, False)]
        self.assertEqual(events, [
            {"content": "部分正文"},
            {"done": True, "full_content": "部分正文", "truncated": True},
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
