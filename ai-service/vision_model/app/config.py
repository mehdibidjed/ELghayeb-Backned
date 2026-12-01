
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

CLASSROOM_DIR = BASE_DIR / "data" / "classroom"
STUDENTS_DIR = BASE_DIR / "data" / "students"
OUTPUT_DIR = BASE_DIR / "outputs"
IMAGE_PATH = CLASSROOM_DIR / "classroom3.jpg"
REGISTRY_PATH = OUTPUT_DIR / "student_registry.pkl"
RECOGNITION_THRESHOLD = 0.45
AMBIGUITY_MARGIN = 0.05
MODEL_NAME = "buffalo_l"
DETECTION_SIZE = (1280, 1280)
DETECTION_THRESHOLD = 0.5
EXECUTION_PROVIDERS = ["CPUExecutionProvider"]

OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
