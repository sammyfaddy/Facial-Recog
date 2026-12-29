"""Facial embedding generation and recognition using DeepFace.

Embeddings are produced with :func:`DeepFace.represent` (Facenet512 by
default) and compared with stored embeddings using cosine distance.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

import numpy as np

MODEL_NAME = "Facenet512"
# Cosine distance threshold for Facenet512 embeddings. Lower = stricter.
DISTANCE_THRESHOLD = 0.35

_DEEPFACE: Any = None


def _get_deepface():
    """Import DeepFace lazily so the module loads without it installed."""
    global _DEEPFACE
    if _DEEPFACE is None:
        from deepface import DeepFace  # type: ignore

        _DEEPFACE = DeepFace
    return _DEEPFACE


def get_embedding(frame_bgr: np.ndarray) -> Optional[List[float]]:
    """Extract a facial embedding vector from a BGR image frame.

    Returns ``None`` when no embedding could be extracted. ``enforce_detection=False``
    keeps the call resilient when a face is not perfectly framed.

    Raises ``RuntimeError`` when ``deepface`` is not installed.
    """
    try:
        DeepFace = _get_deepface()
    except ImportError as exc:
        raise RuntimeError(
            "deepface is not installed. Run: pip install deepface"
        ) from exc
    try:
        resp = DeepFace.represent(
            img_path=frame_bgr,
            model_name=MODEL_NAME,
            enforce_detection=False,
            detector_backend="opencv",
        )
        if not resp:
            return None
        embedding = resp[0].get("embedding")
        if embedding is None:
            return None
        return [float(x) for x in embedding]
    except Exception:
        return None


def cosine_distance(a: List[float], b: List[float]) -> float:
    """Cosine distance between two embedding vectors (0 = identical, 1 = opposite)."""
    va = np.array(a, dtype=np.float64)
    vb = np.array(b, dtype=np.float64)
    na = float(np.linalg.norm(va))
    nb = float(np.linalg.norm(vb))
    if na == 0 or nb == 0:
        return 1.0
    return float(1.0 - float(np.dot(va, vb)) / (na * nb))


def recognize(
    embedding: List[float],
    users: List[Dict[str, Any]],
    threshold: float = DISTANCE_THRESHOLD,
) -> Optional[Dict[str, Any]]:
    """Compare ``embedding`` against every enrolled user.

    Returns ``{"user": <profile>, "distance": <float>}`` for the closest match
    when it is within ``threshold``, otherwise ``None``.
    """
    best_user: Optional[Dict[str, Any]] = None
    best_dist = float("inf")
    for user in users:
        dist = cosine_distance(embedding, user["embedding"])
        if dist < best_dist:
            best_dist = dist
            best_user = user

    if best_user is not None and best_dist <= threshold:
        return {"user": best_user, "distance": round(best_dist, 4)}
    return None
