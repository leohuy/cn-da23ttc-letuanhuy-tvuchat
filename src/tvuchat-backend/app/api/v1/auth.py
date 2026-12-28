import re
import uuid
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_current_user
from app.core.rate_limiter import check_register_rate_limit, record_register_success
from app.db import models
from app.core.security import get_password_hash, verify_password, create_access_token
from app.schemas.auth import (
    RegisterRequest,
    LoginRequest,
    TokenResponse,
    UserProfileResponse,
    UpdateProfileRequest,
    ChangePasswordRequest,
)

router = APIRouter()

def authenticate_user(identifier: str, password: str, db: Session) -> TokenResponse:
    """Hàm xác thực dùng chung cho cả Login JSON và Token Form của OAuth2."""
    clean_id = (identifier or "").strip().lower()
    if not clean_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Thông tin tài khoản hoặc mật khẩu không chính xác.",
            headers={"WWW-Authenticate": "Bearer"}
        )

    # Tìm user theo Email (không phân biệt hoa thường) hoặc truy vấn MSSV sang bảng student_profiles
    user = db.query(models.User).filter(func.lower(models.User.email) == clean_id).first()

    if not user:
        profile = db.query(models.StudentProfile).filter(func.lower(models.StudentProfile.mssv) == clean_id).first()
        if profile:
            user = db.query(models.User).filter(models.User.id == profile.user_id).first()

    if not user or not user.hashed_password or not verify_password(password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Thông tin tài khoản hoặc mật khẩu không chính xác.",
            headers={"WWW-Authenticate": "Bearer"}
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản của bạn đã bị khóa."
        )

    # Lấy hồ sơ sinh viên
    profile = user.profile
    khoa = profile.khoa_tuyen_sinh if profile else "ALL"
    full_name = profile.full_name if profile else "Sinh viên"

    # Tạo JWT Token đính kèm thông tin Khóa tuyển sinh
    access_token = create_access_token(
        subject=user.id,
        extra_data={
            "role": user.role,
            "khoa_tuyen_sinh": khoa
        }
    )

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        user_id=user.id,
        role=user.role,
        full_name=full_name,
        khoa_tuyen_sinh=khoa
    )


@router.post("/register", response_model=UserProfileResponse, status_code=status.HTTP_201_CREATED)
def register_student(
    payload: RegisterRequest,
    request: Request,
    db: Session = Depends(get_db)
):
    """
    Đăng ký tài khoản mới cho Sinh viên (@st.tvu.edu.vn) hoặc Giảng viên (@tvu.edu.vn).
    """
    check_register_rate_limit(request)
    email = payload.email.strip().lower()
    account_type = (payload.account_type or "STUDENT").strip().upper()
    full_name = payload.full_name.strip()

    if not full_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Vui lòng nhập họ và tên."
        )

    if not payload.password or len(payload.password) < 6:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mật khẩu phải có ít nhất 6 ký tự."
        )

    # 1. Kiểm tra loại tài khoản hợp lệ và ràng buộc tên miền email theo đối tượng
    if account_type not in ("STUDENT", "LECTURER"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Loại tài khoản chỉ chấp nhận STUDENT hoặc LECTURER."
        )

    if account_type == "LECTURER":
        if not re.match(r"^[a-zA-Z0-9._%+-]+@tvu\.edu\.vn$", email):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tài khoản Giảng viên bắt buộc sử dụng email hợp lệ có đuôi @tvu.edu.vn."
            )
        role = "LECTURER"
        mssv = None
        khoa_tuyen_sinh = "ALL"
        nganh_hoc = (payload.nganh_hoc or "").strip() or "Giảng viên TVU"
    else:
        if not re.match(r"^[a-zA-Z0-9._%+-]+@st\.tvu\.edu\.vn$", email):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tài khoản Sinh viên bắt buộc sử dụng email hợp lệ có đuôi @st.tvu.edu.vn."
            )
        role = "STUDENT"
        mssv = (payload.mssv or "").strip()
        khoa_tuyen_sinh = (payload.khoa_tuyen_sinh or "K23").strip().upper()
        nganh_hoc = (payload.nganh_hoc or "").strip()

        if not mssv:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Sinh viên vui lòng nhập Mã số sinh viên (MSSV)."
            )
        if not nganh_hoc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Sinh viên vui lòng nhập Ngành học."
            )

    # 2. Kiểm tra Email đã tồn tại chưa
    existing_user = db.query(models.User).filter(models.User.email == email).first()
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email này đã được đăng ký tài khoản trên hệ thống."
        )

    # 3. Kiểm tra MSSV đã tồn tại chưa (chỉ áp dụng cho Sinh viên)
    if mssv:
        existing_mssv = db.query(models.StudentProfile).filter(models.StudentProfile.mssv == mssv).first()
        if existing_mssv:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Mã số sinh viên (MSSV) này đã được sử dụng."
            )

    # 4. Tạo User trong transaction
    user_id = str(uuid.uuid4())
    new_user = models.User(
        id=user_id,
        email=email,
        hashed_password=get_password_hash(payload.password),
        role=role,
        is_active=True
    )
    db.add(new_user)
    db.flush()  # Giữ transaction để lấy user_id

    # 5. Tạo StudentProfile liên kết
    profile = models.StudentProfile(
        user_id=user_id,
        mssv=mssv,
        full_name=full_name,
        khoa_tuyen_sinh=khoa_tuyen_sinh,
        nganh_hoc=nganh_hoc
    )
    db.add(profile)
    try:
        db.commit()
        db.refresh(new_user)
    except IntegrityError as exc:
        db.rollback()
        print(f"[ERROR] register_student IntegrityError: {exc}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Không thể hoàn tất đăng ký (Email/MSSV đã tồn tại hoặc ràng buộc vai trò chưa đồng bộ)."
        )

    record_register_success(request)

    return UserProfileResponse(
        user_id=new_user.id,
        email=new_user.email,
        role=new_user.role,
        mssv=profile.mssv or "",
        full_name=profile.full_name,
        khoa_tuyen_sinh=profile.khoa_tuyen_sinh,
        nganh_hoc=profile.nganh_hoc
    )


@router.post("/login", response_model=TokenResponse)
def login(
    payload: LoginRequest,
    db: Session = Depends(get_db)
):
    """
    Đăng nhập bằng Email hoặc MSSV + Mật khẩu (Dành cho Frontend / JSON Body).
    """
    return authenticate_user(payload.email_or_mssv, payload.password, db)


@router.post("/token", response_model=TokenResponse)
def login_swagger(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db)
):
    """
    Endpoint chuẩn OAuth2 Password Flow (Dành cho nút 'Authorize' trên Swagger UI).
    """
    return authenticate_user(form_data.username, form_data.password, db)


@router.get("/me", response_model=UserProfileResponse)
def get_me(current_user: models.User = Depends(get_current_user)):
    """Trả về thông tin tài khoản hiện tại và vai trò (role) từ JWT Token."""
    profile = current_user.profile
    return UserProfileResponse(
        user_id=current_user.id,
        email=current_user.email,
        role=current_user.role,
        mssv=profile.mssv if profile and profile.mssv else "",
        full_name=profile.full_name if profile and profile.full_name else "Quản trị viên",
        khoa_tuyen_sinh=profile.khoa_tuyen_sinh if profile and profile.khoa_tuyen_sinh else "ALL",
        nganh_hoc=profile.nganh_hoc if profile and profile.nganh_hoc else ""
    )


ALLOWED_STUDENT_KHOA = ("K21", "K22", "K23", "K24", "K25")


@router.patch("/me", response_model=UserProfileResponse)
def update_my_profile(
    payload: UpdateProfileRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Cho phép người dùng cập nhật thông tin cơ bản trong hồ sơ cá nhân."""
    full_name = (payload.full_name or "").strip()
    if not full_name or len(full_name) > 100:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Họ và tên không được để trống và tối đa 100 ký tự."
        )

    is_student = current_user.role == "STUDENT"
    profile = current_user.profile

    if is_student:
        khoa = (payload.khoa_tuyen_sinh or (profile.khoa_tuyen_sinh if profile else "K23")).strip().upper()
        if khoa not in ALLOWED_STUDENT_KHOA:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Khóa tuyển sinh hợp lệ nằm trong khoảng K21 đến K25."
            )
        nganh_hoc = (payload.nganh_hoc or "").strip()
        if not nganh_hoc or len(nganh_hoc) > 100:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Vui lòng nhập Ngành học (tối đa 100 ký tự)."
            )
    else:
        khoa = "ALL"
        default_dept = "Quản trị viên" if current_user.role == "ADMIN" else "Giảng viên TVU"
        nganh_hoc = (payload.nganh_hoc or "").strip()[:100] or (profile.nganh_hoc if profile and profile.nganh_hoc else default_dept)

    if not profile:
        profile = models.StudentProfile(
            user_id=current_user.id,
            mssv=None,
            full_name=full_name,
            khoa_tuyen_sinh=khoa,
            nganh_hoc=nganh_hoc,
        )
        db.add(profile)
    else:
        profile.full_name = full_name
        profile.khoa_tuyen_sinh = khoa
        profile.nganh_hoc = nganh_hoc

    db.commit()
    db.refresh(profile)

    return UserProfileResponse(
        user_id=current_user.id,
        email=current_user.email,
        role=current_user.role,
        mssv=profile.mssv or "",
        full_name=profile.full_name,
        khoa_tuyen_sinh=profile.khoa_tuyen_sinh,
        nganh_hoc=profile.nganh_hoc,
    )


@router.post("/change-password")
def change_my_password(
    payload: ChangePasswordRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Đổi mật khẩu cho tài khoản đang đăng nhập (xác minh mật khẩu cũ trước khi cập nhật)."""
    if not current_user.hashed_password or not verify_password(payload.current_password or "", current_user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mật khẩu hiện tại không chính xác."
        )

    new_pw = payload.new_password or ""
    if len(new_pw) < 6 or len(new_pw) > 128:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mật khẩu mới phải có từ 6 đến 128 ký tự."
        )

    if new_pw == payload.current_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mật khẩu mới phải khác mật khẩu hiện tại."
        )

    current_user.hashed_password = get_password_hash(new_pw)
    db.commit()
    return {"message": "Đã đổi mật khẩu thành công."}
