# condition-service

API đoán tình trạng đồ chơi từ một ảnh, dùng model ONNX do nhóm train. Server ToyFlow gọi API này ở
`POST /api/v1/ai/toy-condition` để gợi ý trên form đăng tin. AI chỉ gợi ý, người đăng tin tự quyết định.

## Đặt model

Chép 3 file từ thư mục `outputs` của notebook vào `model/` (git đang bỏ qua thư mục này):

- `labels.json`: tên model, thứ tự nhãn, kích thước ảnh, mean, std
- `<model>.onnx` và `<model>.onnx.data`: `<model>` phải trùng trường `model` trong `labels.json`

Đổi model: thay 3 file rồi khởi động lại, không phải sửa code.

## Chạy

```bash
python -m venv .venv
.venv/Scripts/activate        # Linux, macOS: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app:app --port 8000
```

Test (không cần model thật): `pip install -r requirements-dev.txt && pytest`

Bật ở server ToyFlow (`server/.env`): `AI_CONDITION_ENABLED=true`, `CONDITION_SERVICE_URL=http://127.0.0.1:8000`.

## API

`GET /health` trả `{"status":"ok","model":"efficientnet_b0"}`.

`POST /predict`, multipart, một file `image` (JPG, PNG, WebP, tối đa 5 MB và 50 megapixel):

```json
{
  "label": "tot",
  "confidence": 0.8213,
  "needs_manual_check": false,
  "image_problem": null,
  "probabilities": { "hong": 0.02, "moi": 0.05, "tot": 0.8213, "tray_xuoc": 0.1087 },
  "model": "efficientnet_b0"
}
```

`image_problem`: `"dark"` ảnh quá tối, `"blurry"` ảnh quá mờ, `null` bình thường. Có vấn đề thì `needs_manual_check` luôn là `true`.

Lỗi: `400` không đọc được ảnh, `401` sai khoá, `413` ảnh quá lớn, `422` thiếu file.

| Biến môi trường | Mặc định | Ý nghĩa |
|---|---|---|
| `MODEL_DIR` | `model` | Thư mục chứa `labels.json` và file ONNX |
| `CONFIDENCE_THRESHOLD` | `0.6` | Dưới mức này thì `needs_manual_check` là `true` |
| `CONDITION_SERVICE_API_KEY` | trống | Nếu đặt, client phải gửi header `X-API-Key`. Nên đặt khi deploy công khai |
| `MODEL_THREADS` | `1` | Số luồng CPU cho mỗi lần đoán |
