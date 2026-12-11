import base64
import binascii
import json
import re
import shutil
import uuid
from pathlib import Path

from app.core.config import settings

_DATA_URL_RE = re.compile(r"^data:image/[a-zA-Z0-9.+-]+;base64,(?P<data>.+)$", re.DOTALL)
_MAX_IMAGE_BYTES = 8 * 1024 * 1024
_MAX_IMAGES = 5
_BACKEND_DIR = Path(__file__).resolve().parents[2]


def _sniff_ext(data: bytes) -> str | None:
    """The extension comes from the bytes themselves, never from the client's MIME claim."""
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    return None


def _images_root() -> Path:
    # A relative setting is anchored to backend/, not the process cwd, so a different
    # systemd WorkingDirectory can't silently point at another (empty) folder.
    root = Path(settings.chat_images_dir)
    return root if root.is_absolute() else (_BACKEND_DIR / root)


def delete_chat_images(paths_json: str | None) -> None:
    """Removes files listed in a ChatMessage.image_paths JSON value; missing files are fine."""
    root = _images_root().resolve()
    for rel in json.loads(paths_json) if paths_json else []:
        target = (root / rel).resolve()
        if root in target.parents:
            target.unlink(missing_ok=True)


def delete_ledger_images(ledger_id: int) -> None:
    shutil.rmtree(_images_root() / str(ledger_id), ignore_errors=True)


def save_chat_images(images: list[str], ledger_id: int) -> list[str]:
    """Decodes data-URL images sent from the chat and writes them to disk, so a receipt
    photo survives a reload instead of only ever existing as "[фото]" in the transcript.
    Returns relative paths (e.g. "3/ab12....jpg"); silently skips anything that doesn't
    parse as a data URL rather than failing the whole chat turn over a bad image."""
    if not images:
        return []
    ledger_dir = _images_root() / str(ledger_id)
    ledger_dir.mkdir(parents=True, exist_ok=True)
    saved: list[str] = []
    for img in images[:_MAX_IMAGES]:
        match = _DATA_URL_RE.match(img.strip())
        # base64 inflates by 4/3 — check before decoding so a huge payload never hits memory twice.
        if not match or len(match.group("data")) > _MAX_IMAGE_BYTES * 4 // 3 + 4:
            continue
        try:
            data = base64.b64decode(match.group("data"), validate=True)
        except (binascii.Error, ValueError):
            continue
        ext = _sniff_ext(data)
        if ext is None:
            continue
        filename = f"{uuid.uuid4().hex}.{ext}"
        (ledger_dir / filename).write_bytes(data)
        saved.append(f"{ledger_id}/{filename}")
    return saved


def resolve_chat_image(relative_path: str, ledger_id: int) -> Path | None:
    """Resolves a stored path back to a file on disk, refusing anything that doesn't sit
    under this ledger's own subdirectory (blocks `..`-style traversal in the URL)."""
    root = _images_root().resolve()
    candidate = (root / relative_path).resolve()
    if root not in candidate.parents:
        return None
    if candidate.parent != (root / str(ledger_id)).resolve():
        return None
    if not candidate.is_file():
        return None
    return candidate
