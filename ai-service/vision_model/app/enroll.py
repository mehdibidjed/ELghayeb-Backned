
from pathlib import Path
import pickle

from app.config import STUDENTS_DIR, OUTPUT_DIR
from app.face_detector import FaceRecognizer
from app.student_registry import StudentRegistry


IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png"}


def main():

    recognizer = FaceRecognizer()
    registry = StudentRegistry()

    student_folders = sorted(
        folder for folder in STUDENTS_DIR.iterdir()
        if folder.is_dir()
    )

    for folder in student_folders:

        student_id = folder.name
        embeddings = []

        print(f"\nProcessing {student_id}...")

        images = sorted(
            image for image in folder.iterdir()
            if image.suffix.lower() in IMAGE_EXTENSIONS
        )

        for image_path in images:

            image, faces = recognizer.process_image(image_path)

            if len(faces) != 1:
                print(
                    f"Skipped {image_path.name}: "
                    f"found {len(faces)} faces"
                )
                continue

            embeddings.append(faces[0]["embedding"])

            print(f"Accepted {image_path.name}")

        if embeddings:
            registry.register(student_id, embeddings)

            print(
                f"Enrolled {student_id}: "
                f"{len(embeddings)} reference photos"
            )
        else:
            print(f"WARNING: No valid images for {student_id}")

    if not registry.students:
        print("\nNo students enrolled.")
        return

    registry_path = OUTPUT_DIR / "student_registry.pkl"

    with open(registry_path, "wb") as file:
        pickle.dump(registry.students, file)

    print("\nEnrollment completed.")
    print(f"Students enrolled: {len(registry.students)}")
    print(f"Registry saved: {registry_path}")


if __name__ == "__main__":
    main()
