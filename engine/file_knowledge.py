"""Private file knowledge store for Hunter.

The authenticated API/UI must call ingest_file only after enforcing user/session
ownership. Binary files and extracted text are private Blob objects. Extraction is
bounded, optional dependencies fail closed, and OCR/vision/translation are adapters.
"""
import hashlib
import json
import os
import re
import time
from pathlib import PurePosixPath

MAX_FILE_BYTES = min(max(int(os.getenv("HUNTER_FILE_MAX_BYTES", "25000000")), 1), 100_000_000)
MAX_TEXT_CHARS = min(max(int(os.getenv("HUNTER_FILE_MAX_TEXT_CHARS", "200000")), 1000), 1_000_000)
PREFIX = os.getenv("HUNTER_FILES_BLOB_PREFIX", "hunter-files/").strip("/") + "/"
ALLOWED = {
    "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp",
    "image/gif": ".gif", "application/pdf": ".pdf",
    "text/plain": ".txt", "text/markdown": ".md", "text/csv": ".csv",
    "application/json": ".json",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
}
TEXT_TYPES = {"text/plain", "text/markdown", "text/csv", "application/json"}


def _client():
    if not os.getenv("BLOB_READ_WRITE_TOKEN"):
        raise RuntimeError("Private Blob storage is not configured")
    from vercel.blob import sync
    return sync


def _safe_name(name):
    # Keep a display-only basename; never use user paths as Blob paths.
    name = PurePosixPath(str(name or "upload")).name
    name = re.sub(r"[^A-Za-z0-9._ -]", "_", name).strip(" .")[:160]
    return name or "upload"


def _extract(data, mime_type):
    if mime_type in TEXT_TYPES:
        return data.decode("utf-8-sig", errors="replace")[:MAX_TEXT_CHARS]
    if mime_type == "application/pdf":
        try:
            from pypdf import PdfReader
            import io
            reader = PdfReader(io.BytesIO(data), strict=False)
            return "\n".join((page.extract_text() or "") for page in reader.pages)[:MAX_TEXT_CHARS]
        except ImportError:
            return ""
    if mime_type.endswith("wordprocessingml.document"):
        try:
            from docx import Document
            import io
            doc = Document(io.BytesIO(data))
            return "\n".join(p.text for p in doc.paragraphs)[:MAX_TEXT_CHARS]
        except ImportError:
            return ""
    if mime_type.startswith("image/"):
        try:
            from PIL import Image
            import io
            import pytesseract
            image = Image.open(io.BytesIO(data))
            image.verify()
            image = Image.open(io.BytesIO(data))
            return pytesseract.image_to_string(image)[:MAX_TEXT_CHARS]
        except (ImportError, Exception):
            # OCR is optional; raw image remains stored for a vision adapter.
            return ""
    return ""


def ingest_file(*, data, filename, mime_type, owner_id, vision=None, translator=None):
    """Store one private file and its searchable text. owner_id must come from auth."""
    if not owner_id or not str(owner_id).strip():
        raise ValueError("Authenticated owner_id is required")
    if not isinstance(data, (bytes, bytearray)) or not data:
        raise ValueError("A non-empty byte payload is required")
    if len(data) > MAX_FILE_BYTES:
        raise ValueError("File exceeds configured size limit")
    if mime_type not in ALLOWED:
        raise ValueError("Unsupported file type")
    payload = bytes(data)
    digest = hashlib.sha256(payload).hexdigest()
    owner = hashlib.sha256(str(owner_id).encode()).hexdigest()
    base = PREFIX + "users/" + owner + "/" + digest
    client = _client()
    client.put_blob(base + ALLOWED[mime_type], payload, access="private",
                    content_type=mime_type, allow_overwrite=True)

    extracted = _extract(payload, mime_type)
    description = ""
    if mime_type.startswith("image/") and callable(vision):
        try:
            description = str(vision(payload, mime_type) or "")[:4000]
        except Exception:
            description = ""
    translated = ""
    if callable(translator) and (extracted or description):
        try:
            translated = str(translator(extracted or description) or "")[:MAX_TEXT_CHARS]
        except Exception:
            translated = ""
    record = {
        "owner": owner, "id": digest, "filename": _safe_name(filename),
        "mime_type": mime_type, "size": len(payload), "sha256": digest,
        "text": extracted, "image_description": description,
        "translation": translated, "created_at": int(time.time()),
    }
    client.put_blob(base + ".json", json.dumps(record, ensure_ascii=False).encode(),
                    access="private", content_type="application/json", allow_overwrite=True)
    if extracted or description or translated:
        client.put_blob(base + ".txt",
                        (extracted + "\n" + description + "\n" + translated).encode(),
                        access="private", content_type="text/plain; charset=utf-8",
                        allow_overwrite=True)
    return {k: v for k, v in record.items() if k != "owner"}


def search_files(*, owner_id, query, limit=20):
    """Search only the caller's namespace; Blob records are untrusted data."""
    if not owner_id or not str(owner_id).strip():
        raise ValueError("Authenticated owner_id is required")
    owner = hashlib.sha256(str(owner_id).encode()).hexdigest()
    terms = set(re.findall(r"[a-z0-9_]{2,}", str(query or "").lower()))
    if not terms:
        return []
    client = _client()
    prefix = PREFIX + "users/" + owner + "/"
    try:
        items = list(client.query_blobs(prefix=prefix, page_size=1000))
    except Exception:
        return []
    hits = []
    for item in items:
        if not item.pathname.endswith(".json"):
            continue
        try:
            record = json.loads(client.get_blob(item.pathname, access="private").body.decode("utf-8"))
            haystack = " ".join(str(record.get(k, "")) for k in
                                ("filename", "mime_type", "text", "image_description", "translation")).lower()
            score = len(terms.intersection(re.findall(r"[a-z0-9_]{2,}", haystack)))
            if score:
                hits.append((score, {k: v for k, v in record.items() if k != "owner"}))
        except Exception:
            continue
    hits.sort(key=lambda x: (x[0], x[1].get("created_at", 0)), reverse=True)
    return [item for _, item in hits[:max(1, min(100, int(limit)))]]
