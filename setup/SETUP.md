# Hướng dẫn cài đặt, triển khai và tái lập kết quả kiểm thử (TVUCHAT)

Tài liệu này mô tả chi tiết các bước cài đặt môi trường, cấu hình dịch vụ đám mây, khởi chạy hệ thống trên máy cục bộ hoặc Docker/Render, và tái lập kết quả đánh giá trên bộ 40 câu hỏi đã báo cáo trước Hội đồng.

---

## 1. Yêu cầu môi trường và dịch vụ cần chuẩn bị

1. **Phần mềm cục bộ** (xem thêm liên kết tải tại `../soft/README.md`):
   - Python `3.11` trở lên (hoặc Docker Desktop nếu chạy bằng container).
   - Tesseract OCR kèm gói ngôn ngữ tiếng Việt (`vie.traineddata`) và tiếng Anh (`eng.traineddata`).
     - Trên Windows: cài đặt mặc định tại `C:\Program Files\Tesseract-OCR\tesseract.exe`.
     - Trên Linux/Docker: cài sẵn tự động qua `docker/Dockerfile`.
2. **Dịch vụ đám mây (đều có gói miễn phí Free Tier):**
   - **Supabase PostgreSQL:** tạo 1 dự án miễn phí tại https://supabase.com và lấy chuỗi kết nối **Session Pooler** (cổng `5432`, hỗ trợ IPv4).
   - **Google AI Studio:** tạo khóa `GEMINI_API_KEY` tại https://aistudio.google.com.

---

## 2. Cấu hình tệp biến môi trường (`.env`)

Sao chép tệp mẫu `setup/.env.example` thành `src/tvuchat-backend/.env` và điền thông tin thật của bạn:

```env
DATABASE_URL=postgresql://postgres.<project_ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
GEMINI_API_KEY=your_gemini_api_key_here
SECRET_KEY=your_random_hex_secret_key_here
```

*(Tùy chọn: có thể bổ sung `GEMINI_PRIMARY_MODEL=gemini-3.5-flash-lite` và `GEMINI_FALLBACK_MODEL=gemini-3.1-flash-lite`.)*

---

## 3. Cài đặt và khởi chạy trên máy cục bộ (Local)

```bash
# Bước 1: Di chuyển vào thư mục Backend
cd src/tvuchat-backend

# Bước 2: (Khuyến nghị) Tạo và kích hoạt môi trường ảo
python -m venv venv
# Windows PowerShell:
.\venv\Scripts\Activate.ps1
# Linux / macOS:
# source venv/bin/activate

# Bước 3: Cài đặt toàn bộ thư viện Python
pip install -r requirements.txt

# Bước 4: Khởi tạo 7 bảng CSDL trên Supabase PostgreSQL
python init_db.py

# Bước 5: Khởi chạy máy chủ hợp nhất (Backend + Frontend)
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Sau khi chạy thành công:
- Truy cập giao diện hệ thống tại: `http://127.0.0.1:8000/`
- Kiểm tra trạng thái máy chủ tại: `http://127.0.0.1:8000/health`
- Xem tài liệu API tương tác tại: `http://127.0.0.1:8000/docs`

*Lưu ý về tài khoản Quản trị viên (Admin):* Sau khi đăng ký một tài khoản trên giao diện web, bạn có thể nâng quyền tài khoản đó thành `ADMIN` trong SQL Editor của Supabase:
```sql
UPDATE users SET role = 'ADMIN' WHERE email = 'your_email@st.tvu.edu.vn';
```

---

## 4. Đóng gói và triển khai bằng Docker / Render

### Chạy container Docker cục bộ
Từ thư mục gốc của repository (`TVUCHAT/`):
```bash
docker build -f docker/Dockerfile -t tvuchat:latest .
docker run -p 8000:8000 --env-file src/tvuchat-backend/.env tvuchat:latest
```

### Triển khai trực tuyến lên Render (Free Web Service)
1. Đẩy mã nguồn lên GitHub (bảo đảm tệp `.env` không được commit).
2. Vào https://dashboard.render.com -> chọn **New + -> Blueprint** -> chọn kho mã nguồn `TVUCHAT`.
3. Render tự đọc tệp `render.yaml` (trỏ tới `./docker/Dockerfile`, kiểm tra sức khỏe `/health`, bật `autoDeploy: true`).
4. Điền 3 biến môi trường `DATABASE_URL`, `GEMINI_API_KEY`, `SECRET_KEY` rồi bấm **Apply**.

---

## 5. Dữ liệu thử nghiệm và tái lập kết quả đánh giá

Thư mục `setup/test-data/` lưu sẵn bộ dữ liệu và kết quả đối chiếu tương ứng với Chương 4 trong báo cáo:
- `tvuchat_ground_truth_40.json`: Bộ 40 câu hỏi kiểm thử và đáp án chuẩn theo 3 nhóm.
- `cham_diem_thu_cong_tvuchat.xlsx`: Bảng chấm điểm đối chiếu thủ công 40 câu (tổng 38,5/40 = 96,25%, đồng bộ Bảng 4.9).
- `ket_qua_danh_gia_ragas_tvuchat.xlsx`: Kết quả chấm điểm tự động RAGAS (đồng bộ Bảng 4.10).

Để chạy lại quy trình đánh giá tự động RAGAS từ mã nguồn:
```bash
cd src/evaluation
python run_ragas_eval.py
```

