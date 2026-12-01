# AkGhayeb – AI-Powered Classroom Attendance System

AkGhayeb is a computer vision-based classroom attendance system designed to identify registered students from classroom photographs and generate attendance reports automatically.

The system uses face detection and facial recognition to compare faces detected in a classroom image against previously enrolled student reference images.

> **Project status:** Prototype / Under Development

## Features

- Face detection using InsightFace.
- Facial feature extraction using ArcFace.
- Student enrollment using multiple reference photographs.
- Face-to-student similarity comparison using cosine similarity.
- One-to-one face-to-student assignment using the Hungarian algorithm.
- Automatic attendance report generation.
- Annotated classroom images with recognition results.
- JSON export for recognition and attendance data.

## How It Works

The application follows this workflow:

1. **Student enrollment:** Reference photographs are processed to extract facial embeddings for each registered student.
2. **Registry creation:** Extracted embeddings are stored in a local student registry.
3. **Classroom image processing:** The system detects faces in a classroom photograph.
4. **Face recognition:** Detected faces are compared against enrolled student embeddings.
5. **Face assignment:** The Hungarian algorithm enforces one-to-one matching between detected faces and registered students.
6. **Attendance generation:** The system compares recognized students against the complete registered student list.
7. **Result export:** Annotated images and JSON reports are generated.

## Technology Stack

| Technology | Purpose |
|---|---|
| Python | Main programming language |
| OpenCV | Image processing and annotation |
| InsightFace | Face detection and recognition |
| ArcFace | Facial embedding extraction |
| ONNX Runtime | Model inference |
| NumPy | Numerical operations and similarity calculations |
| SciPy | Hungarian assignment algorithm |

## Project Structure

```text
AkGhayeb/
│
├── app/
│   ├── __init__.py
│   ├── config.py
│   ├── main.py
│   ├── face_detector.py
│   ├── student_registry.py
│   ├── attendance_engine.py
│   └── enroll.py
│
├── data/
│   ├── classroom/
│   │   ├── classroom1.jpg
│   │   ├── classroom2.jpg
│   │   └── classroom3.jpg
│   │
│   └── students/
│       ├── ST001/
│       │   ├── 1.jpg
│       │   └── 2.jpg
│       │
│       ├── ST002/
│       │   ├── 1.jpg
│       │   └── 2.jpg
│       │
│       └── ST003/
│           ├── 1.jpg
│           └── 2.jpg
│
├── outputs/
│   ├── student_registry.pkl
│   ├── annotated.jpg
│   ├── recognition_results.json
│   └── attendance_report.json
│
├── requirements.txt
└── README.md
```

## Requirements

- Python 3.10 or newer.
- Windows, Linux, or macOS.
- At least 8 GB RAM recommended.
- Internet connection for the initial model download.
- A CPU or compatible inference provider.

The current implementation uses CPU inference by default.

## Installation

### 1. Clone the repository

```bash
git clone https://github.com/AkGhayb/vision_model.git

cd AkGhayeb
```


### 2. Create a virtual environment

Windows:

```powershell
python -m venv venv

venv\Scripts\activate
```

Linux / macOS:

```bash
python3 -m venv venv

source venv/bin/activate
```

### 3. Install dependencies

```bash
pip install -r requirements.txt
```

If SciPy is not included in your requirements:

```bash
pip install scipy
```

### 4. Download the recognition model

InsightFace downloads the configured model automatically when it is initialized for the first time.

The current configuration uses:

```python
MODEL_NAME = "buffalo_l"
```

The model includes face detection and recognition components.

## Dataset Preparation

AkGhayeb requires two types of photographs.

### Student reference photographs

Place reference photographs inside individual student folders:

```text
data/students/
├── ST001/
│   ├── 1.jpg
│   ├── 2.jpg
│   └── 3.jpg
│
├── ST002/
│   ├── 1.jpg
│   ├── 2.jpg
│   └── 3.jpg
```

**Important guidelines:**

- Each folder must represent exactly one student.
- Each reference photograph should contain one clearly visible face.
- Use multiple photographs with different angles and lighting conditions when possible.
- Avoid blurry, heavily occluded, or extremely low-resolution photographs.
- Student IDs must be unique.

The enrollment process skips photographs where no face or multiple faces are detected.

### Classroom photographs

Place classroom photographs inside:

```text
data/classroom/
├── classroom1.jpg
├── classroom2.jpg
└── classroom3.jpg
```

The image configured in `config.py` is used for attendance processing.

For example:

```python
IMAGE_PATH = CLASSROOM_DIR / "classroom1.jpg"
```

## Student Enrollment

Enrollment is a preparation step that extracts facial embeddings from student reference photographs and stores them in the registry.

Run:

```bash
python -m app.enroll
```

The application processes each student folder and extracts valid facial embeddings.

Example output:

```text
Processing ST001...
Accepted 1.jpg
Accepted 2.jpg
Enrolled ST001: 2 reference photos

Processing ST002...
Accepted 1.jpg
Accepted 2.jpg
Enrolled ST002: 2 reference photos

Enrollment completed.
Students enrolled: 2
Registry saved: outputs/student_registry.pkl
```

Enrollment should be repeated whenever student reference photographs or the registered student list change.

**Note:** The enrollment process must save the registry to the same path configured by `REGISTRY_PATH` in `config.py`.

## Running Attendance Recognition

Once enrollment is complete, run:

```bash
python -m app.main
```

The application will:

1. Load the saved student registry.
2. Initialize the face recognition model.
3. Process the configured classroom photograph.
4. Detect faces and extract embeddings.
5. Compare detected faces against enrolled students.
6. Generate recognition and attendance results.
7. Save the annotated photograph and JSON reports.

Example terminal output:

```text
Loading student registry...
Registered students: 3

Image: classroom1.jpg
Image dimensions: 3060x4080
Detected faces: 6

Face recognition results:
Face 1: {'student_id': 'ST001', ...}
Face 2: {'student_id': None, ...}
Face 3: {'student_id': 'ST002', ...}

Attendance report:
ST001: present
ST002: present
ST003: absence_candidate

Results saved in outputs/
```

The actual results depend on image quality, student reference photographs, and recognition thresholds.

## Understanding Attendance Statuses

| Status | Meaning |
|---|---|
| `present` | The student was confidently recognized. |
| `needs_review` | The matching result is ambiguous and requires verification. |
| `absence_candidate` | The student was not confidently recognized in the photograph. |

**Important:** `absence_candidate` does not mean confirmed absent. Face detection or recognition can fail because of occlusion, lighting, camera angle, image quality, or other factors. Human verification is required before recording an absence.

An unknown face also does not automatically identify a particular unrecognized student.

## Output Files

After processing a classroom photograph, the application generates:

### annotated.jpg

The original classroom image with bounding boxes and recognition labels.

- Green: Recognized student.
- Orange: Requires review.
- Red: Unknown face.

### recognition_results.json

Contains individual face recognition results, including:

- Detected face index.
- Recognized student ID, if available.
- Recognition status.
- Similarity score.
- Ambiguity information, where applicable.

### attendance_report.json

Contains the generated attendance status for each registered student.

### student_registry.pkl

Stores the enrolled student facial embeddings.

Only load pickle files generated by your own trusted application.

## Configuration

The main settings are located in:

```text
app/config.py
```

Example:

```python
MODEL_NAME = "buffalo_l"

DETECTION_SIZE = (1280, 1280)

DETECTION_THRESHOLD = 0.5

EXECUTION_PROVIDERS = ["CPUExecutionProvider"]

RECOGNITION_THRESHOLD = 0.45

AMBIGUITY_MARGIN = 0.05
```

### Recognition threshold

`RECOGNITION_THRESHOLD` determines the minimum cosine similarity accepted for a potential identity match.

### Ambiguity margin

`AMBIGUITY_MARGIN` determines how close the best and second-best identity scores can be before a match is considered ambiguous.

These values are initial experimental settings and should be calibrated using representative classroom photographs. They are not universal accuracy guarantees.

## Limitations

AkGhayeb is currently an experimental prototype.

Known limitations include:

- Recognition accuracy depends on reference image quality and classroom conditions.
- Faces that are too small, occluded, or poorly illuminated may not be recognized.
- Similarity thresholds require evaluation and calibration.
- One-to-one assignment prevents duplicate student assignments but does not guarantee correct identities.
- Attendance candidates require human verification.
- The current implementation processes static classroom photographs rather than continuous video streams.
- The system has not yet been validated for production attendance decisions.

## Privacy and Responsible Use

Facial embeddings are biometric data and must be handled responsibly.

Before using the system:

- Obtain appropriate consent and authorization from students or their guardians where applicable.
- Protect student photographs and embedding registries.
- Restrict access to biometric information.
- Define a clear data retention and deletion policy.
- Provide a non-biometric attendance alternative.
- Never treat an automated absence candidate as a confirmed absence without verification.

## Future Improvements

Planned development directions include:

- Improved recognition accuracy through additional reference images.
- More robust handling of occluded and low-quality faces.
- Recognition confidence calibration.
- Human-in-the-loop attendance verification.
- Database integration for student and attendance management.
- FastAPI backend integration.
- ESP32-CAM integration for classroom image capture.
- Performance optimization for edge devices and embedded hardware.
- Evaluation using false acceptance, false rejection, detection recall, and false alerts per classroom session.

## License and Model Usage

The project's source code license should be specified by its maintainers.

**Important:** The pretrained InsightFace model weights have separate licensing and usage restrictions. Check the applicable InsightFace model and pretrained-weight licenses before commercial or production deployment. Do not assume that using the library automatically grants commercial rights to its pretrained models.

## Contributing

Contributions, bug reports, and suggestions are welcome.

1. Fork the repository.
2. Create a feature branch.
3. Make your changes.
4. Test your changes.
5. Submit a pull request.

---

**AkGhayeb** – Exploring computer vision for smarter classroom attendance.
