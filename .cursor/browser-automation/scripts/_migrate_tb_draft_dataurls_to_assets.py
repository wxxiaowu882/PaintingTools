# -*- coding: utf-8 -*-
"""One-shot: move embedded dataURL images in TB draft JSON into drafts/assets links."""
from __future__ import annotations

import base64
import hashlib
import json
import re
import shutil
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
DRAFT = ROOT / "自用工具文件_不部署" / "设计方案确认" / "drafts" / "tb-product-detail-slots.json"
ASSETS = ROOT / "自用工具文件_不部署" / "设计方案确认" / "drafts" / "assets"
URL_PREFIX = "/自用工具文件_不部署/设计方案确认/drafts/assets"
DATA_RE = re.compile(r"^data:(image/[a-zA-Z0-9.+-]+);base64,(.+)$", re.DOTALL)


def ext_for_mime(mime: str) -> str:
    m = (mime or "").lower()
    if "png" in m:
        return ".png"
    if "webp" in m:
        return ".webp"
    if "gif" in m:
        return ".gif"
    if "bmp" in m:
        return ".bmp"
    return ".jpg"


def decode_data_url(src: str):
    m = DATA_RE.match(src.strip())
    if not m:
        return None
    mime = m.group(1)
    try:
        raw = base64.b64decode(m.group(2), validate=False)
    except Exception:
        return None
    if not raw:
        return None
    return mime, raw


def walk_replace(obj, hash_to_url: dict, stats: dict):
    if isinstance(obj, dict):
        src = obj.get("src")
        if isinstance(src, str) and src.startswith("data:image"):
            stats["seen"] += 1
            decoded = decode_data_url(src)
            if not decoded:
                stats["failed_decode"] += 1
                return
            mime, raw = decoded
            digest = hashlib.sha256(raw).hexdigest()
            if digest not in hash_to_url:
                ext = ext_for_mime(mime)
                name = f"migrated_{digest[:16]}_{len(raw)}{ext}"
                path = ASSETS / name
                if not path.exists():
                    path.write_bytes(raw)
                    stats["files_written"] += 1
                else:
                    stats["files_existed"] += 1
                url = f"{URL_PREFIX}/{name}"
                hash_to_url[digest] = url
                stats["unique"] += 1
            obj["src"] = hash_to_url[digest]
            stats["replaced"] += 1
        for v in obj.values():
            walk_replace(v, hash_to_url, stats)
    elif isinstance(obj, list):
        for v in obj:
            walk_replace(v, hash_to_url, stats)


def main() -> None:
    if not DRAFT.exists():
        raise SystemExit(f"missing draft: {DRAFT}")
    ASSETS.mkdir(parents=True, exist_ok=True)

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup = DRAFT.with_name(f"tb-product-detail-slots.pre-asset-migrate-{stamp}.json")
    shutil.copy2(DRAFT, backup)

    before_mb = DRAFT.stat().st_size / (1024 * 1024)
    data = json.loads(DRAFT.read_text(encoding="utf-8"))
    store = data.get("store")
    if not isinstance(store, dict):
        raise SystemExit("draft has no store object")

    stats = {
        "seen": 0,
        "unique": 0,
        "replaced": 0,
        "failed_decode": 0,
        "files_written": 0,
        "files_existed": 0,
    }
    hash_to_url = {}
    walk_replace(store, hash_to_url, stats)

    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    data["savedAt"] = now
    data["updatedAt"] = now
    if isinstance(data.get("_meta"), dict):
        data["_meta"]["updatedAt"] = now
    if isinstance(store.get("_meta"), dict):
        store["_meta"]["updatedAt"] = now
        store["_meta"]["assetMigratedAt"] = now

    # Keep prev as immediate rollback too
    prev = DRAFT.with_name("tb-product-detail-slots.prev.json")
    try:
        shutil.copy2(DRAFT, prev)
    except Exception:
        pass

    DRAFT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    after_mb = DRAFT.stat().st_size / (1024 * 1024)

    # recount
    text = DRAFT.read_text(encoding="utf-8")
    remain = text.count("data:image")
    print("backup", backup.name)
    print("before_mb", round(before_mb, 2))
    print("after_mb", round(after_mb, 2))
    print(stats)
    print("remaining_data_image_markers", remain)
    print("assets_files", len(list(ASSETS.glob("*"))))


if __name__ == "__main__":
    main()
