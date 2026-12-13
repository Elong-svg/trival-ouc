"""Local development server. Production uses gunicorn app:app."""
from app import app

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000)
