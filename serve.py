"""Local preview server that behaves like GitHub Pages for clean URLs.

Run from the project root:  python serve.py   then open http://localhost:8000
/published loads published.html, just as it does on the live site.
"""
import http.server
import os
import sys


class CleanURLHandler(http.server.SimpleHTTPRequestHandler):
    def send_head(self):
        path = self.path.split("?", 1)[0].split("#", 1)[0]
        local = self.translate_path(path)
        if not os.path.exists(local) and os.path.exists(local + ".html"):
            rest = self.path[len(path):]
            self.path = path + ".html" + rest
        return super().send_head()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    print(f"Serving on http://localhost:{port}  (Ctrl+C to stop)")
    http.server.ThreadingHTTPServer(("", port), CleanURLHandler).serve_forever()
