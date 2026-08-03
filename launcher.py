"""
Desktop entry point: starts the Flask server on a background thread and
opens it in a native window via pywebview, so the user never sees or needs
to open a browser/localhost manually.
"""

import threading
import time

import webview

import config
from app import create_app

app = create_app()


def run_server():
    app.run(
        host=config.HOST,
        port=config.PORT,
        debug=False,
        use_reloader=False,
    )


def wait_for_server(host, port, timeout=10):
    import socket

    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection((host, port), timeout=0.5):
                return True
        except OSError:
            time.sleep(0.1)
    return False


if __name__ == "__main__":
    threading.Thread(target=run_server, daemon=True).start()
    wait_for_server(config.HOST, config.PORT)

    webview.create_window(
        "Race Management System",
        f"http://{config.HOST}:{config.PORT}",
        width=1400,
        height=900,
    )
    webview.start()
