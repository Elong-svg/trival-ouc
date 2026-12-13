"""Document extraction and speech synthesis without persistent uploads."""
import asyncio
from zipfile import ZipFile

import edge_tts
from flask import Blueprint, Response, current_app, jsonify, request

media = Blueprint("media", __name__)
TEXT_LIMIT = 10_000


def _paragraphs(stream, extension):
    if extension == "pdf":
        import pdfplumber

        with pdfplumber.open(stream) as pdf:
            for page in pdf.pages:
                yield page.extract_text()
    elif extension == "docx":
        from docx import Document
        from docx.table import Table

        with ZipFile(stream) as archive:
            if sum(part.file_size for part in archive.infolist()) > 64 * 1024 * 1024:
                raise ValueError("document too large")
        stream.seek(0)
        for block in Document(stream).iter_inner_content():
            if isinstance(block, Table):
                for row in block.rows:
                    cells = [cell.text.strip() for cell in row.cells]
                    if any(cells):
                        yield " | ".join(cells)
            else:
                yield block.text
    else:
        from codecs import getreader

        yield getreader("utf-8-sig")(stream).read(TEXT_LIMIT + 1)


def extract_text(stream, extension):
    text = ""
    for paragraph in _paragraphs(stream, extension):
        if not paragraph or not paragraph.strip():
            continue
        text += ("\n\n" if text else "") + paragraph
        if len(text) > TEXT_LIMIT:
            return text[:TEXT_LIMIT] + "\n\n...（文件内容过长，已截断）"
    return text


@media.post("/api/upload")
def upload():
    file = request.files.get("file")
    if not file or not file.filename:
        return jsonify(error="未选择文件"), 400
    _, dot, extension = file.filename.lower().rpartition(".")
    if not dot or extension not in {"txt", "md", "pdf", "docx"}:
        return jsonify(error="仅支持 PDF、DOCX、TXT、MD 文件"), 400
    try:
        text = extract_text(file.stream, extension)
    except Exception as exc:
        # Different parsers raise different errors. Do not log document data.
        current_app.logger.warning("Document extraction failed (%s)", type(exc).__name__)
        return jsonify(error="无法解析文件，请检查文件格式、加密状态或 UTF-8 编码"), 422
    if not text:
        return jsonify(error="未提取到文字，请上传含可复制文字的文件"), 422
    return jsonify(success=True, filename=file.filename, file_type=extension,
                   content=text, length=len(text))


async def synthesize(text, voice):
    speech = edge_tts.Communicate(text, voice)
    audio = bytearray()
    async for chunk in speech.stream():
        if chunk["type"] == "audio":
            audio.extend(chunk["data"])
    return bytes(audio)


@media.post("/api/tts")
def tts():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get("text"), str):
        return jsonify(error="请提供要朗读的文本"), 400
    text = data["text"].strip()
    voice = data.get("voice", "zh-CN-XiaoxiaoNeural")
    if not text or len(text) > TEXT_LIMIT or not isinstance(voice, str) or not voice.strip():
        return jsonify(error="请检查朗读音色和文本长度（最多 10000 字）"), 400
    try:
        audio = asyncio.run(synthesize(text, voice))
        if not audio:
            raise ValueError("empty audio")
    except Exception as exc:
        current_app.logger.warning("Speech synthesis failed (%s)", type(exc).__name__)
        return jsonify(error="语音合成失败，请稍后重试"), 502
    return Response(audio, mimetype="audio/mpeg",
                    headers={"Content-Disposition": "attachment;filename=tts.mp3"})
