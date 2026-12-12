"""Rebuild assets/og-card.png, the 1200x630 link preview image.

Serves the site locally, opens og/card.html in headless Chrome (which reads the
real heatmap, so the card always matches the live data) and saves a screenshot.
Run from the repo root:  python make_og_card.py
Needs Google Chrome or Chromium installed. The Refresh data workflow runs this
after every data refresh. Exits non-zero if the card didn't build.
"""
import functools
import http.server
import os
import shutil
import subprocess
import sys
import tempfile
import threading

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "assets", "og-card.png")


def find_chrome():
    for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser"):
        path = shutil.which(name)
        if path:
            return path
    env = os.environ.get("CHROME")
    if env and os.path.exists(env):
        return env
    sys.exit("No Chrome/Chromium found (set CHROME=/path/to/chrome).")


def main():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    handler = functools.partial(Quiet, directory=ROOT)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_address[1]}/og/card.html"

    chrome = find_chrome()
    with tempfile.TemporaryDirectory() as tmp:
        shot = os.path.join(tmp, "card.png")
        base = [chrome, "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
                "--force-device-scale-factor=1", "--window-size=1200,630",
                "--virtual-time-budget=15000", f"--user-data-dir={tmp}/profile"]
        dom = subprocess.run(base + ["--dump-dom", url], capture_output=True, text=True, timeout=120).stdout
        if "<title>og-card: ready</title>" not in dom:
            server.shutdown()
            sys.exit("Card page did not build (heatmap rows not found).")
        subprocess.run(base + [f"--screenshot={shot}", url], capture_output=True, timeout=120, check=True)
        if not os.path.exists(shot) or os.path.getsize(shot) < 20000:
            server.shutdown()
            sys.exit("Screenshot missing or blank.")
        shutil.copyfile(shot, OUT)
    server.shutdown()
    print(f"Wrote {os.path.relpath(OUT, ROOT)}")


if __name__ == "__main__":
    main()
