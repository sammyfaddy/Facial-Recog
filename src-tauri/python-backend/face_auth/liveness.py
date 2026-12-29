"""Real-time liveness and optics checks using MediaPipe Face Mesh.

The detector tracks two independent signals across frames:

* **Blink** — Eye Aspect Ratio (EAR) drops below a threshold and then rises
  back above it, indicating the user closed and reopened their eyes.
* **Head movement (yaw)** — The nose tip drifts left/right relative to the
  cheeks, indicating the user turned their head slightly.

Both must occur before :attr:`liveness_passed` becomes true. The detector is
stateful: create one instance per WebSocket connection and call
:meth:`process` for every frame.
"""

from __future__ import annotations

from typing import Any, Dict

import cv2
import mediapipe as mp
import numpy as np

mp_face_mesh = mp.solutions.face_mesh

# MediaPipe Face Mesh landmark indices (468 landmarks).
LEFT_EYE = [33, 160, 158, 133, 153, 144]
RIGHT_EYE = [362, 385, 387, 263, 373, 380]
NOSE_TIP = 1
LEFT_CHEEK = 234
RIGHT_CHEEK = 454

# Tuning constants.
EAR_THRESHOLD = 0.22          # EAR below this => eye closed.
EAR_CONSEC_FRAMES = 2         # Consecutive below-threshold frames to arm a blink.
HEAD_YAW_THRESHOLD = 0.08     # Deviation from centred head ratio to count as a turn.
HEAD_BASELINE_FRAMES = 15     # Frames used to establish the centred head ratio.


def eye_aspect_ratio(
    landmarks: Any,
    eye_indices: list[int],
    img_w: int,
    img_h: int,
) -> float:
    """Compute the Eye Aspect Ratio for one eye."""
    pts = [
        (landmarks[idx].x * img_w, landmarks[idx].y * img_h)
        for idx in eye_indices
    ]
    (_, _), p2, p3, p4, p5, p6 = pts
    a = float(np.linalg.norm(np.array(p2) - np.array(p6)))
    b = float(np.linalg.norm(np.array(p3) - np.array(p5)))
    c = float(np.linalg.norm(np.array(pts[0]) - np.array(p4)))
    if c == 0:
        return 1.0
    return (a + b) / (2.0 * c)


class LivenessDetector:
    def __init__(self) -> None:
        self.face_mesh = mp_face_mesh.FaceMesh(
            static_image_mode=False,
            max_num_faces=1,
            refine_landmarks=True,
            min_detection_confidence=0.5,
            min_tracking_confidence=0.5,
        )

        # Latched progress flags — once true they stay true until reset().
        self.blink_detected = False
        self.head_moved = False
        self.liveness_passed = False

        # Blink state machine.
        self._ear_below_counter = 0
        self._blink_started = False

        # Head-yaw baseline (centred position) tracking.
        self._baseline_head_ratio: float | None = None
        self._head_baseline_frames = 0
        self._head_baseline_set = False

    def reset(self) -> None:
        """Clear all progress flags so a new scan can begin."""
        self.blink_detected = False
        self.head_moved = False
        self.liveness_passed = False
        self._ear_below_counter = 0
        self._blink_started = False
        self._baseline_head_ratio = None
        self._head_baseline_frames = 0
        self._head_baseline_set = False

    def close(self) -> None:
        self.face_mesh.close()

    def process(self, frame_bgr: np.ndarray) -> Dict[str, Any]:
        """Run liveness detection on a single BGR frame.

        Returns a dict with real-time progress flags and diagnostics the
        frontend can turn into live prompts.
        """
        img_h, img_w = frame_bgr.shape[:2]
        frame_rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
        results = self.face_mesh.process(frame_rgb)

        liveness: Dict[str, Any] = {
            "face_detected": False,
            "ear": None,
            "head_ratio": None,
            "blink_detected": self.blink_detected,
            "head_moved": self.head_moved,
            "liveness_passed": self.liveness_passed,
        }

        if not results.multi_face_landmarks:
            return liveness

        liveness["face_detected"] = True
        landmarks = results.multi_face_landmarks[0].landmark

        # ---- Blink via Eye Aspect Ratio ----
        ear_left = eye_aspect_ratio(landmarks, LEFT_EYE, img_w, img_h)
        ear_right = eye_aspect_ratio(landmarks, RIGHT_EYE, img_w, img_h)
        ear = (ear_left + ear_right) / 2.0
        liveness["ear"] = round(float(ear), 4)

        if ear < EAR_THRESHOLD:
            self._ear_below_counter += 1
            if self._ear_below_counter >= EAR_CONSEC_FRAMES:
                self._blink_started = True
        else:
            if self._blink_started and self._ear_below_counter > 0:
                # Eye reopened after being closed => a full blink.
                self.blink_detected = True
            self._ear_below_counter = 0

        # ---- Head yaw via nose-to-cheek horizontal ratio ----
        nose = landmarks[NOSE_TIP]
        left_cheek = landmarks[LEFT_CHEEK]
        right_cheek = landmarks[RIGHT_CHEEK]
        denom = right_cheek.x - left_cheek.x
        if abs(denom) > 1e-6:
            ratio = (nose.x - left_cheek.x) / denom
        else:
            ratio = 0.5
        liveness["head_ratio"] = round(float(ratio), 4)

        # Establish the centred-head baseline from the first few frames.
        if not self._head_baseline_set:
            if self._baseline_head_ratio is None:
                self._baseline_head_ratio = ratio
                self._head_baseline_frames = 1
            else:
                self._baseline_head_ratio = (
                    self._baseline_head_ratio * self._head_baseline_frames + ratio
                ) / (self._head_baseline_frames + 1)
                self._head_baseline_frames += 1
            if self._head_baseline_frames >= HEAD_BASELINE_FRAMES:
                self._head_baseline_set = True

        if self._head_baseline_set:
            if abs(ratio - self._baseline_head_ratio) > HEAD_YAW_THRESHOLD:
                self.head_moved = True

        self.liveness_passed = self.blink_detected and self.head_moved
        liveness["blink_detected"] = self.blink_detected
        liveness["head_moved"] = self.head_moved
        liveness["liveness_passed"] = self.liveness_passed
        return liveness
