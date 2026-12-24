#!/usr/bin/env python3
"""Build store packages from this folder.

  python3 scripts/build.py            -> dist/costofexile-helper-<version>-chrome.zip  (Chrome Web Store)
                                         dist/costofexile-helper-<version>-firefox.zip (addons.mozilla.org)
                                         dist/chrome/, dist/firefox/                    (unpacked, for testing)

Differences from the source manifest (which is set up for local development):
  - localhost / 127.0.0.1 are removed from the content-script matches (store builds run only on costofexile.com)
  - Firefox: background "scripts" instead of a service worker, plus its add-on id and minimum version
"""
import json
import shutil
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FILES = ["background.js", "content.js", "lib.js", "popup.html", "popup.js", "icons/icon16.png", "icons/icon32.png",
         "icons/icon48.png", "icons/icon128.png"]
DEV_HOSTS = ("http://127.0.0.1/*", "http://localhost/*")


def manifest(target):
    m = json.loads((ROOT / "manifest.json").read_text())
    for cs in m["content_scripts"]:
        cs["matches"] = [u for u in cs["matches"] if u not in DEV_HOSTS]
    if target == "firefox":
        m["background"] = {"scripts": ["lib.js", "background.js"]}
        m["browser_specific_settings"] = {"gecko": {"id": "helper@costofexile.com", "strict_min_version": "121.0",
                                                    "data_collection_permissions": {"required": ["none"]}}}
    return m


def main():
    dist = ROOT / "dist"
    shutil.rmtree(dist, ignore_errors=True)
    version = json.loads((ROOT / "manifest.json").read_text())["version"]
    for target in ("chrome", "firefox"):
        out = dist / target
        for f in FILES:
            (out / f).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / f, out / f)
        (out / "manifest.json").write_text(json.dumps(manifest(target), indent=2) + "\n")
        z = dist / f"costofexile-helper-{version}-{target}.zip"
        with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
            for p in sorted(out.rglob("*")):
                if p.is_file():
                    zf.write(p, p.relative_to(out).as_posix())
        print(f"{z.relative_to(ROOT)}  {z.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
