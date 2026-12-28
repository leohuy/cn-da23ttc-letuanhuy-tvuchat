from pydantic import BaseModel
from typing import Optional

# Dữ liệu Sinh viên / Giảng viên gửi lên khi Đăng ký
class RegisterRequest(BaseModel):
    account_type: str = "STUDENT"  # STUDENT hoặc LECTURER
    email: str
    password: str
    full_name: str
    mssv: Optional[str] = None
    khoa_tuyen_sinh: Optional[str] = None
    nganh_hoc: Optional[str] = None

# Dữ liệu gửi lên khi Đăng nhập
class LoginRequest(BaseModel):
    email_or_mssv: str
    password: str

# Cấu trúc trả về của JWT Token
class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user_id: str
    role: str
    full_name: str
    khoa_tuyen_sinh: str

# Cấu trúc Hồ sơ Sinh viên trả về
class UserProfileResponse(BaseModel):
    user_id: str
    email: str
    role: str
    mssv: str
    full_name: str
    khoa_tuyen_sinh: str
    nganh_hoc: str

    class Config:
        from_attributes = True


# Dữ liệu cập nhật hồ sơ cá nhân (Họ tên, Khóa tuyển sinh, Ngành học)
class UpdateProfileRequest(BaseModel):
    full_name: str
    khoa_tuyen_sinh: Optional[str] = None
    nganh_hoc: Optional[str] = None


# Dữ liệu đổi mật khẩu tài khoản đang đăng nhập
class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str
