"""FastAPI WebSocket router for face enrollment and verification.

The ``/ws/face`` endpoint accepts base64-encoded JPEG frames plus mode
metadata (``enroll`` or ``verify``), runs liveness + recognition, and streams
back JSON status updates so the React UI can show live prompts and transitions.
"""

from __future__ import annotations

import base64
from datetime import datetime
import json
import os
from typing import Any

import cv2
import numpy as np
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from . import database, liveness, recognizer

router = APIRouter()


@router.get("/api/users")
def list_users() -> dict[str, Any]:
    """Return enrolled user summaries (without raw embeddings)."""
    database.init_db()
    users = [
        {"id": u["id"], "name": u["name"], "age": u["age"]}
        for u in database.get_all_users()
    ]
    return {"users": users}


@router.delete("/api/users")
def reset_users() -> dict[str, Any]:
    """Delete all enrolled face profiles so a new user can enroll."""
    database.init_db()
    conn = database.get_connection()
    try:
        conn.execute("DELETE FROM users")
        conn.commit()
    finally:
        conn.close()
    return {"deleted": True}


def _decode_frame(b64: str) -> np.ndarray | None:
    """Decode a base64 JPEG (optionally a data URL) into a BGR numpy frame."""
    if "," in b64:
        b64 = b64.split(",", 1)[1]
    try:
        img_bytes = base64.b64decode(b64)
    except Exception:
        return None
    arr = np.frombuffer(img_bytes, dtype=np.uint8)
    frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    return frame


def _liveness_prompt(liv: dict[str, Any]) -> str:
    """Build a human-readable prompt from missing liveness signals."""
    prompts: list[str] = []
    if not liv.get("blink_detected"):
        prompts.append("Please blink")
    if not liv.get("head_moved"):
        prompts.append("Turn your head slightly left or right")
    if not prompts:
        return "Hold still..."
    return " and ".join(prompts)


def _save_intruder_photo(frame: np.ndarray) -> str | None:
    """Save an unrecognized face frame to the user's Desktop."""
    try:
        desktop_dir = os.path.join(os.path.expanduser("~"), "Desktop")
        os.makedirs(desktop_dir, exist_ok=True)
        stamp = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
        filename = f"intruder_{stamp}.jpg"
        out_path = os.path.join(desktop_dir, filename)
        if cv2.imwrite(out_path, frame):
            return out_path
    except Exception:
        pass
    return None


@router.websocket("/ws/face")
async def face_ws(websocket: WebSocket) -> None:
    await websocket.accept()
    det = liveness.LivenessDetector()
    try:
        while True:
            raw = await websocket.receive_text()
            try:
                payload = json.loads(raw)
            except json.JSONDecodeError:
                await websocket.send_json(
                    {"status": "error", "message": "Invalid JSON payload"}
                )
                continue

            mode: str = payload.get("mode", "verify")
            name: str | None = payload.get("name")
            age: Any = payload.get("age")
            frame_b64: str | None = payload.get("frame")

            if not frame_b64:
                await websocket.send_json(
                    {"status": "error", "message": "No frame provided"}
                )
                continue

            frame = _decode_frame(frame_b64)
            if frame is None:
                await websocket.send_json(
                    {"status": "error", "message": "Could not decode frame"}
                )
                continue

            liv = det.process(frame)

            response: dict[str, Any] = {
                "status": "scanning",
                "liveness": liv,
                "user": None,
                "message": "Scanning...",
            }

            if mode == "enroll":
                if not liv["face_detected"]:
                    response["message"] = "No face detected. Please center your face."
                elif liv["liveness_passed"]:
                    embedding = recognizer.get_embedding(frame)
                    if embedding is None:
                        response["message"] = (
                            "Could not extract facial embedding. Try again."
                        )
                    else:
                        database.init_db()
                        uid = database.save_user(name or "Unknown", int(age or 0), embedding)
                        response["status"] = "enrolled"
                        response["user"] = {
                            "id": uid,
                            "name": name or "Unknown",
                            "age": int(age or 0),
                        }
                        response["message"] = (
                            f"Enrolled {response['user']['name']} successfully."
                        )
                else:
                    response["message"] = _liveness_prompt(liv)
            else:  # verify
                database.init_db()
                users = database.get_all_users()
                if not liv["face_detected"]:
                    response["message"] = "No face detected."
                elif not liv["liveness_passed"]:
                    response["message"] = _liveness_prompt(liv)
                else:
                    embedding = recognizer.get_embedding(frame)
                    if embedding is None:
                        response["message"] = "Could not extract facial embedding."
                    elif not users:
                        response["status"] = "no_enrolled_user"
                        response["message"] = (
                            "No enrolled user found. Please enroll first."
                        )
                    else:
                        result = recognizer.recognize(embedding, users)
                        if result is None:
                            saved_path = _save_intruder_photo(frame)
                            response["status"] = "failed"
                            response["intruder_image"] = saved_path
                            response["message"] = "Face not recognized."
                        else:
                            response["status"] = "matched"
                            response["user"] = result["user"]
                            response["message"] = (
                                f"Welcome back, {result['user']['name']}!"
                            )

            await websocket.send_json(response)
    except WebSocketDisconnect:
        pass
    finally:
        det.close()
