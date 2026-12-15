#!/usr/bin/env python3
"""Serve the workbench on localhost only."""

import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parent
APP = ROOT / 'app'


class Handler(SimpleHTTPRequestHandler):
    def do_POST(self):
        self.send_error(405, "Uploads are not accepted. PDFs stay in the browser.")

    def do_PUT(self):
        self.send_error(405, "Uploads are not accepted. PDFs stay in the browser.")

    def list_directory(self, path):
        self.send_error(404, "Directory listing is disabled.")
        return None

    def translate_path(self, path):
        parsed = unquote(urlparse(path).path)
        if parsed in ("/", "/index.html"):
            return str(APP / 'index.html')
        if parsed.startswith('/samples/'):
            target = ROOT / 'samples' / parsed[len('/samples/'):]
            return str(target)
        rel = parsed.lstrip('/')
        candidate = (APP / rel).resolve()
        # Stay inside app/ for non-sample paths
        if not str(candidate).startswith(str(APP.resolve())):
            return str(APP / 'index.html')
        return str(candidate)


def main():
    parser = argparse.ArgumentParser(description="Local-only materials workbench")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    if args.host not in {"127.0.0.1", "localhost", "::1"}:
        raise SystemExit("Refusing to bind to a non-local address.")
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"Materials workbench at http://{args.host}:{args.port}/")
    print("PDFs are read in the browser. This server does not accept uploads.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
