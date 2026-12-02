TOPIC_DEFINITIONS = {
    "DANG_KY_HOC_PHAN": {
        "id": "DANG_KY_HOC_PHAN",
        "name": "Đăng ký học phần, Học lại & Cải thiện điểm",
        "shortName": "Đăng ký HP & Học lại",
        "color": "#0054A6",
        "keywords": [
            "học lại", "cải thiện", "đăng ký học phần", "đăng ký môn", "tín chỉ",
            "rút học phần", "hủy học phần", "điểm f", "rớt môn", "mở lớp"
        ]
    },
    "XET_TOT_NGHIEP": {
        "id": "XET_TOT_NGHIEP",
        "name": "Điều kiện xét Tốt nghiệp & Chuẩn đầu ra",
        "shortName": "Xét Tốt nghiệp",
        "color": "#16A34A",
        "keywords": [
            "tốt nghiệp", "ra trường", "chuẩn đầu ra", "ngoại ngữ", "tiếng anh",
            "tin học", "chứng chỉ", "khóa luận", "thực tập", "bằng tốt nghiệp"
        ]
    },
    "HOC_PHI_HOC_BONG": {
        "id": "HOC_PHI_HOC_BONG",
        "name": "Học phí, Miễn giảm & Học bổng khuyến khích",
        "shortName": "Học phí & Học bổng",
        "color": "#F59E0B",
        "keywords": [
            "học phí", "miễn giảm", "học bổng", "gia hạn", "đóng tiền",
            "chính sách", "trợ cấp", "khuyến khích học tập"
        ]
    },
    "BAO_LUU_CHUYEN_NGANH": {
        "id": "BAO_LUU_CHUYEN_NGANH",
        "name": "Bảo lưu kết quả, Tạm dừng & Chuyển ngành",
        "shortName": "Bảo lưu & Chuyển ngành",
        "color": "#0284C7",
        "keywords": [
            "bảo lưu", "tạm dừng", "nghỉ học", "chuyển ngành", "chuyển trường",
            "quay lại học", "nhập học lại"
        ]
    },
    "DIEM_CANH_BAO": {
        "id": "DIEM_CANH_BAO",
        "name": "Cách tính điểm GPA & Cảnh báo học vụ",
        "shortName": "Điểm GPA & Cảnh báo",
        "color": "#059669",
        "keywords": [
            "gpa", "điểm trung bình", "thang điểm", "hệ 4", "điểm chữ",
            "cảnh báo học vụ", "buộc thôi học", "xếp loại", "học lực", "rèn luyện"
        ]
    }
}


def classify_academic_topic(question: str) -> str:
    """Phân loại câu hỏi sinh viên vào 1 trong 5 nhóm chủ đề học vụ TVU."""
    if not question:
        return "DANG_KY_HOC_PHAN"

    q_lower = question.lower()
    best_topic = "DANG_KY_HOC_PHAN"
    max_hits = 0

    for topic_code, meta in TOPIC_DEFINITIONS.items():
        hits = sum(1 for kw in meta["keywords"] if kw in q_lower)
        if hits > max_hits:
            max_hits = hits
            best_topic = topic_code

    return best_topic

