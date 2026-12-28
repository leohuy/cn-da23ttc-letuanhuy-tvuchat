from sqlalchemy import text
from app.db.session import engine, Base
from app.db import models

def init_database():
    """Khởi tạo toàn bộ các bảng trong CSDL Supabase PostgreSQL và cập nhật cột topic nếu chưa có."""
    print("[INFO] Đang kết nối CSDL và khởi tạo các bảng...")
    try:
        Base.metadata.create_all(bind=engine)
        print("[SUCCESS] Khởi tạo toàn bộ các bảng thành công!")

        # Bổ sung cột topic vào bảng conversations nếu chưa tồn tại
        with engine.connect() as conn:
            conn.execute(text("ALTER TABLE conversations ADD COLUMN IF NOT EXISTS topic VARCHAR(100);"))
            conn.commit()
            print("[SUCCESS] Đã cập nhật cột topic cho bảng conversations!")
    except Exception as e:
        print(f"[ERROR] Lỗi khi tạo bảng CSDL: {e}")

if __name__ == "__main__":
    init_database()

