# Xây dựng trợ lý Chatbot tự động giải đáp quy chế đào tạo dựa trên Gemini API và FAISS

Hệ thống Web Chatbot (TVUCHAT) hỗ trợ sinh viên và giảng viên Đại học Trà Vinh tra cứu nhanh quy chế, quy định học vụ theo từng khóa tuyển sinh và đính kèm trích dẫn nguồn PDF gốc.

## Thông tin thực hiện
- **Sinh viên:** Lê Tuấn Huy (MSSV: 110123105, Lớp: DA23TTC)
- **Giảng viên hướng dẫn:** ThS. Nguyễn Khắc Quốc
- **Đơn vị:** Khoa Công nghệ Thông tin, Trường Kỹ thuật và Công nghệ, Đại học Trà Vinh
- **Email:** 110123105@st.tvu.edu.vn
- **Điện thoại:** *(Điền số điện thoại của bạn tại đây)*

## Cấu trúc thư mục
- `src/`: Mã nguồn hệ thống (`tvuchat-backend`, `tvuchat-frontend`) và kịch bản đánh giá (`evaluation`).
- `setup/`: Hướng dẫn cài đặt chi tiết (`SETUP.md`), mẫu cấu hình (`.env.example`) và bộ dữ liệu kiểm thử (`test-data/`).
- `docker/`: Tệp `Dockerfile` đóng gói ứng dụng.
- `progress-report/`: Báo cáo tiến độ đồ án.
- `thesis/`: Báo cáo đồ án (`doc/`, `pdf/`, `html/`, `abs/`).
- `refs/`: Các văn bản quy chế gốc của Đại học Trà Vinh dùng làm nguồn dữ liệu và tham khảo.
- `soft/`: Danh sách phần mềm hỗ trợ cài đặt.

## Hướng dẫn chạy nhanh
Xem hướng dẫn chi tiết tại [setup/SETUP.md](setup/SETUP.md).

**1. Chạy bằng Python:**
- Tạo tệp `src/tvuchat-backend/.env` theo mẫu `setup/.env.example` (điền `DATABASE_URL`, `GEMINI_API_KEY`, `SECRET_KEY`).
- Cài thư viện và khởi chạy:
```bash
cd src/tvuchat-backend
pip install -r requirements.txt
python init_db.py
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
- Mở trình duyệt tại `http://127.0.0.1:8000/`.

**2. Chạy bằng Docker:**
```bash
docker build -f docker/Dockerfile -t tvuchat:latest .
docker run -p 8000:8000 --env-file src/tvuchat-backend/.env tvuchat:latest
```

## Công nghệ sử dụng
- **Backend & AI:** Python 3.11+, FastAPI, SQLAlchemy, Google Gemini API (`gemini-embedding-001`, `gemini-3.5-flash-lite`), FAISS, Tesseract OCR.
- **Cơ sở dữ liệu:** PostgreSQL (Supabase).
- **Frontend:** HTML, Tailwind CSS, JavaScript, Chart.js.
- **Triển khai:** Docker, Render.
