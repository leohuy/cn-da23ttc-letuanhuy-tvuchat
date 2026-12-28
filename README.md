# TVUCHAT - Xây dựng trợ lý Chatbot tự động giải đáp quy chế đào tạo dựa trên Gemini API và FAISS

Hệ thống trợ lý học vụ thông minh trên nền tảng Web ứng dụng kiến trúc **Retrieval-Augmented Generation (RAG)** giúp sinh viên và giảng viên Đại học Trà Vinh tra cứu nhanh các văn bản quy chế, quy định đào tạo theo đúng khóa tuyển sinh, kèm thẻ trích dẫn mở trực tiếp tệp PDF gốc theo số trang.

---

## 1. Thông tin tác giả và liên hệ

| Thông tin | Chi tiết |
| :--- | :--- |
| **Tên đề tài** | Xây dựng trợ lý Chatbot tự động giải đáp quy chế đào tạo dựa trên Gemini API và FAISS |
| **Sinh viên thực hiện** | Lê Tuấn Huy |
| **MSSV** | 110123105 |
| **Lớp** | DA23TTC |
| **Đơn vị** | Khoa Công nghệ Thông tin, Trường Kỹ thuật và Công nghệ, Đại học Trà Vinh |
| **Giảng viên hướng dẫn** | ThS. Nguyễn Khắc Quốc |
| **Email liên hệ** | 110123105@st.tvu.edu.vn |
| **Số điện thoại** | *(Cập nhật số điện thoại của bạn tại đây)* |

---

## 2. Cấu trúc thư mục Repository

```text
TVUCHAT/
├── README.md                        # Tài liệu tổng quan, hướng dẫn chạy và thông tin liên hệ
├── render.yaml                      # Cấu hình triển khai tự động trên Render (Blueprint)
├── docker/                          # Tập tin cấu hình đóng gói và triển khai Docker
│   └── Dockerfile
├── setup/                           # Hướng dẫn cài đặt, cấu hình mẫu và dữ liệu kiểm thử báo cáo
│   ├── SETUP.md                     # Hướng dẫn cài đặt chi tiết (Local, Docker, Render)
│   ├── .env.example                 # Mẫu tệp biến môi trường
│   └── test-data/                   # Bộ 40 câu hỏi chuẩn và kết quả đánh giá (Thủ công & RAGAS)
├── src/                             # Mã nguồn hệ thống và kịch bản đánh giá thực nghiệm
│   ├── tvuchat-backend/             # Máy chủ FastAPI, lõi RAG, FAISS, OCR tiếng Việt
│   ├── tvuchat-frontend/            # Giao diện Web (HTML, Tailwind CSS, JavaScript)
│   └── evaluation/                  # Kịch bản đánh giá tự động RAGAS và tổng hợp kết quả
├── progress-report/                 # Báo cáo tiến độ thực hiện đồ án
├── thesis/                          # Tài liệu văn bản và sản phẩm báo cáo Đồ án
│   ├── doc/                         # Tệp báo cáo Word (.docx)
│   ├── pdf/                         # Tệp báo cáo / poster định dạng .pdf
│   ├── html/                        # Tài liệu dạng web (nếu có)
│   └── abs/                         # Slide thuyết trình (.ppt/.pptx) và video minh họa
├── refs/                            # Các văn bản quy chế gốc của Đại học Trà Vinh dùng tham khảo
└── soft/                            # Danh sách phần mềm và công cụ hỗ trợ cài đặt
```

---

## 3. Sơ đồ triển khai hệ thống

```mermaid
flowchart LR
    U[Người dùng Web\nKhách / Sinh viên / Giảng viên / Admin] -->|HTTPS / REST & SSE| R

    subgraph R[Container Docker - Render / Máy chủ cục bộ]
        FE[Giao diện tĩnh\nsrc/tvuchat-frontend]
        API[FastAPI Backend\nsrc/tvuchat-backend]
        OCR[Hybrid OCR\npdfplumber + pypdfium2 + Tesseract]
        FAISS[(Chỉ mục Vector FAISS\nIndexFlatL2 768 chiều)]
        PDF[(Kho tệp PDF gốc\ndata/pdfs)]
        FE <--> API
        API <--> OCR
        API <--> FAISS
        API <--> PDF
    end

    API <-->|HTTPS| GEM[Google Gemini API\ngemini-embedding-001\ngemini-3.5-flash-lite]
    API <-->|PostgreSQL Pooler| SUP[(Supabase PostgreSQL\n7 bảng nghiệp vụ)]
```

---

## 4. Hướng dẫn chạy nhanh

Xem hướng dẫn cài đặt đầy đủ, sơ đồ triển khai và cách tái lập kết quả đánh giá tại [setup/SETUP.md](setup/SETUP.md).

### Cách 1: Chạy trực tiếp bằng Python (Local)
1. Cài đặt **Python 3.11+** và **Tesseract OCR** kèm gói ngôn ngữ tiếng Việt (`vie`).
2. Tạo tệp `src/tvuchat-backend/.env` từ mẫu [setup/.env.example](setup/.env.example) và điền `DATABASE_URL`, `GEMINI_API_KEY`, `SECRET_KEY`.
3. Cài đặt thư viện và khởi chạy máy chủ hợp nhất (phục vụ cả API và giao diện tại `http://127.0.0.1:8000`):

```bash
cd src/tvuchat-backend
pip install -r requirements.txt
python init_db.py
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

4. Mở trình duyệt truy cập `http://127.0.0.1:8000/` (đăng nhập/đăng ký hoặc dùng chế độ Khách), hoặc `http://127.0.0.1:8000/docs` để xem tài liệu Swagger API.

### Cách 2: Chạy bằng Docker
Từ thư mục gốc `TVUCHAT/`:

```bash
docker build -f docker/Dockerfile -t tvuchat:latest .
docker run -p 8000:8000 --env-file src/tvuchat-backend/.env tvuchat:latest
```

---

## 5. Công nghệ chính sử dụng
- **Backend:** Python 3.11+, FastAPI, Uvicorn, SQLAlchemy ORM, JWT, Bcrypt.
- **Lõi AI & RAG:** Google Gemini API (`gemini-embedding-001`, `gemini-3.5-flash-lite`), FAISS (`IndexFlatL2`, 768 chiều), `pdfplumber`, `pypdfium2`, Tesseract OCR tiếng Việt.
- **Cơ sở dữ liệu:** PostgreSQL trên nền tảng đám mây Supabase (7 bảng quan hệ).
- **Frontend:** HTML5, Tailwind CSS, Vanilla JavaScript, Marked.js, DOMPurify, Chart.js.
- **Triển khai:** Docker và Render Web Service (HTTPS, Auto-Deploy từ GitHub).

