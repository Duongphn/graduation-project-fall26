"""API đoán tình trạng đồ chơi từ một ảnh (model ONNX do nhóm train, xem README.md)."""

import hmac
import io
import json
import os
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
import onnxruntime as ort
from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from PIL import Image, ImageOps

MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_PIXELS = 50_000_000
FORMATS = ("JPEG", "PNG", "WEBP")
LABELS = {"moi", "tot", "tray_xuoc", "hong"}


class ConditionModel:
    """Đọc labels.json và <model>.onnx. Thứ tự nhãn luôn lấy từ labels.json, không viết cứng."""

    def __init__(self, model_dir: Path):
        meta = json.loads((model_dir / "labels.json").read_text(encoding="utf-8"))
        self.name: str = meta["model"]
        self.classes: list[str] = meta["classes"]
        if set(self.classes) != LABELS:
            raise ValueError(f"labels.json phải có đúng 4 nhãn {sorted(LABELS)}")
        self.size: int = meta["img_size"]
        self.mean = np.array(meta["mean"], dtype=np.float32)
        self.std = np.array(meta["std"], dtype=np.float32)
        options = ort.SessionOptions()
        options.intra_op_num_threads = int(os.getenv("MODEL_THREADS", "1"))
        self.session = ort.InferenceSession(
            str(model_dir / f"{self.name}.onnx"), options, providers=["CPUExecutionProvider"]
        )
        self.input_name = self.session.get_inputs()[0].name

    def preprocess(self, image: Image.Image) -> np.ndarray:
        """Giống eval_tf của notebook: Resize(size * 1.14) theo cạnh ngắn, CenterCrop, Normalize."""
        short = int(self.size * 1.14)
        w, h = image.size
        w, h = (short, int(short * h / w)) if w <= h else (int(short * w / h), short)
        image = image.resize((w, h), Image.Resampling.BILINEAR)
        left, top = round((w - self.size) / 2), round((h - self.size) / 2)
        image = image.crop((left, top, left + self.size, top + self.size))
        x = (np.asarray(image, dtype=np.float32) / 255 - self.mean) / self.std
        return x.transpose(2, 0, 1)[None]

    def predict(self, image: Image.Image) -> dict[str, float]:
        logits = self.session.run(None, {self.input_name: self.preprocess(image)})[0][0]
        exp = np.exp(logits - logits.max())
        return dict(zip(self.classes, (exp / exp.sum()).astype(float).tolist()))


def read_image(data: bytes) -> Image.Image:
    if not data:
        raise HTTPException(400, "Ảnh rỗng.")
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "Ảnh lớn hơn 5 MB.")
    try:
        image = Image.open(io.BytesIO(data), formats=FORMATS)
        if image.width * image.height > MAX_PIXELS:
            raise HTTPException(413, "Ảnh có độ phân giải quá lớn.")
        # Ảnh điện thoại lưu hướng xoay trong EXIF
        return ImageOps.exif_transpose(image).convert("RGB")
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(400, "Không đọc được ảnh. Chỉ nhận JPG, PNG hoặc WebP.") from error


def create_app(model_dir: Path | None = None) -> FastAPI:
    directory = model_dir or Path(os.getenv("MODEL_DIR", Path(__file__).parent / "model"))
    threshold = float(os.getenv("CONFIDENCE_THRESHOLD", "0.6"))
    api_key = os.getenv("CONDITION_SERVICE_API_KEY", "").strip()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.model = ConditionModel(Path(directory))
        yield

    app = FastAPI(title="ToyFlow condition service", lifespan=lifespan)

    @app.get("/health")
    def health() -> dict:
        return {"status": "ok", "model": app.state.model.name}

    # def thường (không async): FastAPI chạy trong thread pool, không chặn /health
    @app.post("/predict")
    def predict(image: UploadFile = File(...), x_api_key: str = Header(default="")) -> dict:
        if api_key and not hmac.compare_digest(x_api_key.encode(), api_key.encode()):
            raise HTTPException(401, "Sai API key.")
        probabilities = app.state.model.predict(read_image(image.file.read(MAX_IMAGE_BYTES + 1)))
        label = max(probabilities, key=probabilities.get)
        confidence = probabilities[label]
        return {
            "label": label,
            "confidence": round(confidence, 4),
            "needs_manual_check": confidence < threshold,
            "probabilities": {k: round(v, 4) for k, v in probabilities.items()},
            "model": app.state.model.name,
        }

    return app


app = create_app()
