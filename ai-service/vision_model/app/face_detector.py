
import cv2
from insightface.app import FaceAnalysis

from app.config import (
    MODEL_NAME,
    DETECTION_SIZE,
    DETECTION_THRESHOLD,
    EXECUTION_PROVIDERS,
)


class FaceRecognizer:

    def __init__(self):

        self.model = FaceAnalysis(
            name=MODEL_NAME,
            providers=EXECUTION_PROVIDERS,
        )

        self.model.prepare(
            ctx_id=-1,
            det_size=DETECTION_SIZE,
            det_thresh=DETECTION_THRESHOLD,
        )

    def process_image(self, image_path):

        image = cv2.imread(str(image_path))

        if image is None:
            raise ValueError("Image could not be loaded")

        faces = self.model.get(image)

        results = []

        for index, face in enumerate(faces):

            results.append({
                "face_id": index + 1,
                "bbox": face.bbox.tolist(),
                "detection_confidence": float(face.det_score),
                "embedding": face.normed_embedding.tolist(),
            })

        return image, results
