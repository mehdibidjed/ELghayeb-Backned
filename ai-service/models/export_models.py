import os
from ultralytics import YOLO

os.chdir(os.path.dirname(os.path.abspath(__file__)))

print("Downloading and exporting yolov8n-pose to ONNX...")
model_pose = YOLO("yolov8n-pose.pt")
model_pose.export(format="onnx")

print("Downloading and exporting yolov8n to ONNX...")
model_det = YOLO("yolov8n.pt")
model_det.export(format="onnx")

print("ONNX models exported successfully!")
