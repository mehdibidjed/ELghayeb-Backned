"""Model 1 — face detection + ArcFace embeddings, via vision_model's FaceRecognizer."""

import threading

import cv2
import numpy as np

from . import settings  # noqa: F401  (puts vision_model on sys.path)
from app.face_detector import FaceRecognizer  # vision_model/app/face_detector.py

CLOSE_UP_DET_SIZE = (640, 640)  # fallback when the 1280 pass finds no face


class FaceEngine:
    def __init__(self):
        self._recognizer = None
        self._lock = threading.Lock()

    @property
    def loaded(self) -> bool:
        return self._recognizer is not None

    def load(self):
        # First call downloads buffalo_l (~280 MB) into ~/.insightface.
        with self._lock:
            if self._recognizer is None:
                self._recognizer = FaceRecognizer()

    def detect(self, image: np.ndarray) -> list[dict]:
        """Same output shape as FaceRecognizer.process_image, but from memory (no file).

        vision_model detects at 1280x1280, tuned for small faces at the back of a
        classroom. At that size SCRFD misses a face that fills the frame (enrolment
        selfie, someone close to a laptop webcam), so when nothing is found we retry
        at 640, then at 640 with a border that makes the face look smaller.
        """
        self.load()
        model = self._recognizer.model
        det = model.det_model
        with self._lock:  # one inference at a time: the CPU is the bottleneck anyway
            default_size = det.input_size
            faces, offset = model.get(image), 0
            try:
                if not faces:
                    det.input_size = CLOSE_UP_DET_SIZE
                    faces = model.get(image)
                if not faces:
                    offset = max(image.shape[:2]) // 2
                    padded = cv2.copyMakeBorder(image, offset, offset, offset, offset, cv2.BORDER_CONSTANT, value=(0, 0, 0))
                    faces = model.get(padded)
            finally:
                det.input_size = default_size
        return [
            {
                "face_id": i + 1,
                "bbox": [round(float(v) - offset, 1) for v in f.bbox.tolist()],
                "det_score": round(float(f.det_score), 4),
                "embedding": f.normed_embedding.astype(np.float32),
            }
            for i, f in enumerate(faces)
        ]


def decode_image(data: bytes) -> np.ndarray:
    image = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Image could not be decoded")
    return image


engine = FaceEngine()
