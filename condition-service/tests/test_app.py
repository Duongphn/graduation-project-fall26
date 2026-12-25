"""Test bằng model ONNX tí hon tự tạo: đoán theo màu trung bình, không cần file model thật."""

import io
import json
import sys
from pathlib import Path

import numpy as np
import onnx
import pytest
from fastapi.testclient import TestClient
from onnx import TensorProto, helper, numpy_helper
from PIL import Image, ImageFilter

sys.path.insert(0, str(Path(__file__).parents[1]))
from app import ConditionModel, create_app  # noqa: E402

CLASSES = ["hong", "moi", "tot", "tray_xuoc"]


@pytest.fixture
def model_dir(tmp_path):
    # đỏ → hong, xanh lá → moi, xanh dương → tot
    weight = np.array([[4, 0, 0, 0], [0, 4, 0, 0], [0, 0, 4, 0]], dtype=np.float32)
    graph = helper.make_graph(
        [
            helper.make_node("GlobalAveragePool", ["image"], ["p"]),
            helper.make_node("Flatten", ["p"], ["f"]),
            helper.make_node("MatMul", ["f", "w"], ["logits"]),
        ],
        "tiny",
        [helper.make_tensor_value_info("image", TensorProto.FLOAT, ["batch", 3, 224, 224])],
        [helper.make_tensor_value_info("logits", TensorProto.FLOAT, ["batch", 4])],
        [numpy_helper.from_array(weight, "w")],
    )
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 17)], ir_version=9)
    onnx.save(model, tmp_path / "tiny.onnx")
    meta = dict(model="tiny", classes=CLASSES, img_size=224, mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225])
    (tmp_path / "labels.json").write_text(json.dumps(meta), encoding="utf-8")
    return tmp_path


@pytest.fixture
def client(model_dir):
    with TestClient(create_app(model_dir)) as c:
        yield c


def picture(color=(255, 0, 0), size=(400, 300), fmt="JPEG", **kw):
    out = io.BytesIO()
    textured(color, size).save(out, fmt, **kw)
    return out.getvalue()


def textured(color, size=(400, 300)):
    """Ảnh một màu có vân, vì ảnh trơn hoàn toàn bị coi là ảnh mờ."""
    noise = np.random.default_rng(0).integers(-20, 21, (size[1], size[0], 1))
    return Image.fromarray((np.array(color) + noise).clip(0, 255).astype(np.uint8), "RGB")


def send(client, data, **kw):
    return client.post("/predict", files={"image": ("a.jpg", data, "image/jpeg")}, **kw)


def test_health(client):
    assert client.get("/health").json() == {"status": "ok", "model": "tiny"}


@pytest.mark.parametrize("color,label", [((255, 0, 0), "hong"), ((0, 255, 0), "moi"), ((0, 0, 255), "tot")])
def test_label_follows_labels_json_order(client, color, label):
    body = send(client, picture(color)).json()
    assert body["label"] == label
    assert body["needs_manual_check"] is False
    assert sum(body["probabilities"].values()) == pytest.approx(1, abs=0.001)


def test_low_confidence_needs_manual_check(client):
    # Màu trung bình của ImageNet: mọi nhãn gần bằng nhau
    body = send(client, picture((124, 116, 104))).json()
    assert body["confidence"] < 0.6 and body["needs_manual_check"] is True


@pytest.mark.parametrize("fmt", ["PNG", "WEBP"])
def test_other_formats(client, fmt):
    assert send(client, picture(fmt=fmt)).status_code == 200


@pytest.mark.parametrize("size", [(1, 1), (30, 2000), (2000, 30), (224, 224)])
def test_odd_sizes(client, size):
    assert send(client, picture(size=size)).status_code == 200


def test_transparent_png(client):
    out = io.BytesIO()
    Image.new("RGBA", (300, 300), (255, 0, 0, 0)).save(out, "PNG")
    assert send(client, out.getvalue()).status_code == 200


@pytest.mark.parametrize("data", [b"", b"khong phai anh", picture()[:200], picture(fmt="GIF")])
def test_bad_files(client, data):
    assert send(client, data).status_code == 400


@pytest.mark.parametrize(
    "change,problem",
    [
        (lambda im: im, None),
        (lambda im: im.filter(ImageFilter.GaussianBlur(12)), "blurry"),
        (lambda im: im.point(lambda v: v // 12), "dark"),
    ],
)
def test_image_problem(client, change, problem):
    out = io.BytesIO()
    change(textured((255, 0, 0))).save(out, "PNG")
    body = send(client, out.getvalue()).json()
    assert body["image_problem"] == problem
    assert body["needs_manual_check"] is (problem is not None)


def test_missing_file(client):
    assert client.post("/predict").status_code == 422


def test_too_large(client):
    assert send(client, picture() + b"0" * (5 * 1024 * 1024)).status_code == 413


def test_too_many_pixels(client):
    assert send(client, picture(size=(8000, 7000))).status_code == 413


def test_api_key(model_dir, monkeypatch):
    monkeypatch.setenv("CONDITION_SERVICE_API_KEY", "k1")
    with TestClient(create_app(model_dir)) as c:
        assert send(c, picture()).status_code == 401
        assert send(c, picture(), headers={"X-API-Key": "sai"}).status_code == 401
        assert send(c, picture(), headers={"X-API-Key": "k1"}).status_code == 200
        assert c.get("/health").status_code == 200


def test_rejects_unknown_labels(model_dir):
    meta = json.loads((model_dir / "labels.json").read_text(encoding="utf-8"))
    meta["classes"] = ["a", "b", "c", "d"]
    (model_dir / "labels.json").write_text(json.dumps(meta), encoding="utf-8")
    with pytest.raises(ValueError):
        ConditionModel(model_dir)
