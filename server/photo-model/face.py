"""Read one JPEG on stdin. Print ok, no_face or many_faces (staff photo upload, PH-1)."""
import os
from pathlib import Path
import sys
os.environ.setdefault("OPENCV_IO_MAX_IMAGE_PIXELS", "4194304")

import cv2 as cv
import numpy as np

cv.setNumThreads(1)
models = Path(os.environ.get("PHOTO_MODEL_DIR", "/opt/myprayer/models"))
image = cv.imdecode(np.frombuffer(sys.stdin.buffer.read(), np.uint8), cv.IMREAD_COLOR)
if image is None:
    print("unreadable")
    sys.exit(0)
detector = cv.FaceDetectorYN.create(str(models / "yunet.onnx"), "", (image.shape[1], image.shape[0]))
_, faces = detector.detect(image)
count = 0 if faces is None else len(faces)
print("ok" if count == 1 else "no_face" if count == 0 else "many_faces")
