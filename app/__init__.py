"""Application factory and Gunicorn entry point."""
import mimetypes
import os
from pathlib import Path

from dotenv import dotenv_values
from flask import Flask, jsonify, request

from .chat import chat
from .media import media
from .campus import configure as configure_campus

ROOT = Path(__file__).resolve().parent.parent


def _local_key():
    # Preserve the original local setup. Never send another provider's key to GLM.
    try:
        from api_key import GLM_API_KEY
    except ImportError:
        return None
    return GLM_API_KEY


def _knowledge():
    files = sorted((ROOT / "knowledge_base").glob("*.md"),
                   key=lambda path: (path.name != "core.md", path.name))
    return "\n\n---\n\n".join(path.read_text(encoding="utf-8") for path in files)


def create_app(config=None):
    # Some Windows registries map .svg to image/svg, which breaks external <use>.
    mimetypes.add_type('image/svg+xml', '.svg')
    app = Flask(__name__, static_folder=str(ROOT / "static"), static_url_path="")
    env = {**dotenv_values(ROOT / ".env"), **dotenv_values(ROOT / ".env.local")}
    revision = ROOT / "REVISION"
    app.config.from_mapping(
        MAX_CONTENT_LENGTH=20 * 1024 * 1024,
        API_KEY=os.getenv("GLM_API_KEY") or _local_key() or env.get("GLM_API_KEY"),
        API_BASE_URL="https://open.bigmodel.cn/api/paas/v4/chat/completions",
        API_MODEL=os.getenv("GLM_MODEL") or env.get("GLM_MODEL") or "glm-4.1v-thinking-flash",
        AMAP_WEB_KEY=os.getenv("AMAP_WEB_KEY") or env.get("AMAP_WEB_KEY"),
        KNOWLEDGE_BASE=_knowledge(),
        REVISION=revision.read_text(encoding="ascii").strip()[:12] if revision.is_file() else "local",
    )
    if config:
        app.config.update(config)

    app.register_blueprint(chat)
    app.register_blueprint(media)
    configure_campus(app, ROOT)

    @app.get("/")
    def index():
        return app.send_static_file("index.html")

    @app.get("/teacher")
    @app.get("/campus")
    @app.get("/parent")
    @app.get("/operations")
    @app.get("/classroom")
    def portal():
        return app.send_static_file("portal.html")

    @app.get("/api/health")
    def health():
        return jsonify(status="ok", service="YExplorer AI", revision=app.config["REVISION"],
                       has_api_key=bool(app.config["API_KEY"]), model=app.config["API_MODEL"])

    @app.get("/api/map-config")
    def map_config():
        # Browser SDK identifier only. Do not expose other settings.
        return jsonify(key=app.config["AMAP_WEB_KEY"])

    @app.errorhandler(413)
    def too_large(error):
        return jsonify(error="请求过大，请减少附件，单次请求上限为 20 MB"), 413

    @app.errorhandler(404)
    @app.errorhandler(405)
    def routing_error(error):
        if request.path.startswith("/api/"):
            return jsonify(error=error.name), error.code
        return error

    return app


app = create_app()
