
import numpy as np


class StudentRegistry:

    def __init__(self):
        self.students = {}

    def register(self, student_id, embeddings):
        normalized = []

        for embedding in embeddings:
            embedding = np.asarray(
                embedding,
                dtype=np.float32
            )

            norm = np.linalg.norm(embedding)

            if norm == 0:
                continue

            normalized.append(embedding / norm)

        if normalized:
            self.students[student_id] = normalized

    def identify(self, face_embedding, threshold):
        face_embedding = np.asarray(
            face_embedding,
            dtype=np.float32
        )

        norm = np.linalg.norm(face_embedding)

        if norm == 0:
            return None, -1.0

        face_embedding = face_embedding / norm

        best_student = None
        best_score = -1.0

        for student_id, references in self.students.items():

            for reference in references:

                score = float(np.dot(face_embedding, reference))

                if score > best_score:
                    best_score = score
                    best_student = student_id

        if best_score < threshold:
            return None, best_score

        return best_student, best_score
