"""Publish the resume: visible content unchanged, hidden document metadata removed.
Source lives in the private folder.  Run: python -I tools/ingest/resume.py"""
import os
import sys
from pathlib import Path

import pymupdf as fitz

ROOT = Path(__file__).resolve().parents[2]

def _local_config(root):
    import json
    f = root / ".albruh.local.json"
    return json.loads(f.read_text(encoding="utf8")) if f.exists() else {}


def _private_dir(root):
    import os
    p = os.environ.get("ALBRUH_PRIVATE") or _local_config(root).get("private")
    if not p or not Path(p).exists():
        raise SystemExit("private folder not configured: set ALBRUH_PRIVATE or .albruh.local.json")
    return Path(p)


PRIVATE = _private_dir(ROOT)
src = PRIVATE / "resume" / "AlbertYoussefResume.new.pdf"
dst = ROOT / "public" / "AlbertYoussefResume.pdf"

doc = fitz.open(src)
doc.set_metadata({})
doc.del_xml_metadata()
doc.save(dst, garbage=4, deflate=True, clean=True, incremental=False)
doc.close()

chk = fitz.open(dst)
meta = {k: v for k, v in (chk.metadata or {}).items() if v and k not in ("format", "encryption")}
xmp = chk.get_xml_metadata()
print("pages", chk.page_count, "metadata", meta, "xmp", len(xmp or ""))
raw = dst.read_bytes()
for marker in (b"/Author", b"/Keywords", b"/Creator", b"ns.adobe.com/xap"):
    if marker in raw:
        print("still present:", marker.decode())
sys.exit(0)
