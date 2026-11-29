"""Empacota extension/ em public/dark-clips-extension.zip com caminhos POSIX limpos."""
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXT_DIR = ROOT / "extension"
OUT_ZIP = ROOT / "public" / "dark-clips-extension.zip"

manifest = json.loads((EXT_DIR / "manifest.json").read_text(encoding="utf-8"))
OUT_ZIP.parent.mkdir(parents=True, exist_ok=True)

files = sorted(p for p in EXT_DIR.rglob("*") if p.is_file() and p.name != ".DS_Store")
with zipfile.ZipFile(OUT_ZIP, "w", compression=zipfile.ZIP_DEFLATED) as zf:
    for f in files:
        arcname = f.relative_to(EXT_DIR).as_posix()
        zf.write(f, arcname)

print(f"PACK_OK: {OUT_ZIP.name} | version={manifest.get('version')} | files={len(files)} | bytes={OUT_ZIP.stat().st_size}")
