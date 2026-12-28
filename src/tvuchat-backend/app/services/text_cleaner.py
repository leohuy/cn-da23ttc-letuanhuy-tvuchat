import re
import unicodedata

def clean_vietnamese_text(text: str) -> str:
    """Làm sạch văn bản PDF: chuẩn hóa Unicode dựng sẵn (NFC), sửa lỗi font VNI và khoảng trắng thừa."""
    if not text:
        return ""
    
    # Đưa toàn bộ văn bản về chuẩn Unicode dựng sẵn (NFC) để tránh phân mảnh dấu tổ hợp (NFD)
    text = unicodedata.normalize("NFC", text)
    
    # Sửa lỗi ký tự VNI cũ (ƣ/Ƣ -> ư/Ư) còn sót sau khi chuẩn hóa NFC
    vni_map = {
        "ƣ": "ư",
        "Ƣ": "Ư",
    }
    for old, new in vni_map.items():
        text = text.replace(old, new)
        
    # Loại bỏ các gạch dọc bảng biểu rác do pdfplumber tạo ra
    text = re.sub(r'\|\s*', ' ', text)
    
    # Thu gọn khoảng trắng thừa và dòng trống liên tiếp
    text = re.sub(r'[ \t]+', ' ', text)
    text = re.sub(r'\n\s*\n+', '\n', text)
    
    return text.strip()