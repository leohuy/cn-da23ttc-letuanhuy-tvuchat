import time
import threading
from collections import deque
from typing import Optional
from fastapi import HTTPException, Request, status


class SlidingWindowRateLimiter:
    """Bộ giới hạn tần suất theo cửa sổ trượt lưu trên RAM, an toàn đa luồng."""

    def __init__(self):
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = {}
        self._last_cleanup = time.time()

    def _prune_old(self, now: float) -> None:
        """Dọn dẹp các bucket đã hết hạn định kỳ để tránh phình bộ nhớ RAM."""
        if now - self._last_cleanup < 600:
            return
        self._last_cleanup = now
        expired_keys = [
            key for key, dq in self._buckets.items()
            if not dq or (now - dq[-1]) > 86400
        ]
        for key in expired_keys:
            self._buckets.pop(key, None)

    def check_and_record(
        self,
        key: str,
        limit: int,
        window_seconds: int,
        detail_message: str,
        consume: bool = True,
    ) -> None:
        now = time.time()
        with self._lock:
            self._prune_old(now)
            dq = self._buckets.setdefault(key, deque())
            cutoff = now - window_seconds
            while dq and dq[0] <= cutoff:
                dq.popleft()

            if len(dq) >= limit:
                retry_after = max(1, int(window_seconds - (now - dq[0])))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=detail_message,
                    headers={"Retry-After": str(retry_after)},
                )

            if consume:
                dq.append(now)

    def reset_all(self) -> None:
        """Dùng cho kiểm thử tự động."""
        with self._lock:
            self._buckets.clear()


rate_limiter = SlidingWindowRateLimiter()


def get_client_ip(request: Request) -> str:
    """Lấy địa chỉ IP thật của người dùng phía sau Reverse Proxy (Render / Nginx)."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first_ip = forwarded.split(",")[0].strip()
        if first_ip:
            return first_ip
    real_ip = request.headers.get("x-real-ip")
    if real_ip and real_ip.strip():
        return real_ip.strip()
    return request.client.host if request.client and request.client.host else "unknown"


def check_register_rate_limit(request: Request) -> None:
    """
    Kiểm tra giới hạn đăng ký theo IP trước khi xử lý:
    - Chống spam thử liên tục: tối đa 15 lần gửi / 10 phút / IP.
    - Giới hạn tạo tài khoản thành công: tối đa 5 tài khoản / giờ / IP (chỉ ghi nhận khi tạo thành công).
    """
    ip = get_client_ip(request)
    rate_limiter.check_and_record(
        key=f"register:attempt:ip:{ip}:10m",
        limit=15,
        window_seconds=600,
        detail_message="Bạn đang gửi yêu cầu đăng ký quá nhiều lần liên tiếp. Vui lòng thử lại sau ít phút.",
        consume=True,
    )
    rate_limiter.check_and_record(
        key=f"register:success:ip:{ip}:1h",
        limit=5,
        window_seconds=3600,
        detail_message="Mạng hoặc thiết bị này đã tạo đủ 5 tài khoản mới trong 1 giờ qua. Vui lòng thử lại sau.",
        consume=False,
    )


def record_register_success(request: Request) -> None:
    """Chỉ ghi nhận vào bộ đếm 5 tài khoản/giờ sau khi đăng ký thành công vào CSDL."""
    ip = get_client_ip(request)
    rate_limiter.check_and_record(
        key=f"register:success:ip:{ip}:1h",
        limit=5,
        window_seconds=3600,
        detail_message="Mạng hoặc thiết bị này đã tạo đủ 5 tài khoản mới trong 1 giờ qua. Vui lòng thử lại sau.",
        consume=True,
    )


def enforce_chat_rate_limit(
    request: Request,
    user_id: Optional[str],
    user_role: Optional[str],
    is_cache_hit: bool = False,
) -> None:
    """
    Giới hạn tốc độ hỏi đáp phân tầng theo vai trò:
    - Khách (Guest): tối đa 8 câu/phút/IP, 20 câu/ngày/IP (phù hợp Wi-Fi dùng chung) và trần chung 120 lượt Gemini/ngày cho toàn bộ Khách.
    - Sinh viên / Giảng viên: tối đa 8 câu/phút và 40 câu/ngày theo tài khoản.
    - Quản trị viên: tối đa 20 câu/phút và 200 câu/ngày.
    Nếu câu hỏi đã có trong bộ nhớ đệm (is_cache_hit=True), không trừ vào hạn mức ngày để tiết kiệm quota.
    """
    ip = get_client_ip(request)

    if not user_id:
        rate_limiter.check_and_record(
            key=f"chat:guest:ip:{ip}:1m",
            limit=8,
            window_seconds=60,
            detail_message="Bạn đang gửi câu hỏi quá nhanh ở chế độ Khách. Vui lòng chờ khoảng 1 phút hoặc đăng nhập bằng tài khoản TVU.",
        )
        if not is_cache_hit:
            rate_limiter.check_and_record(
                key=f"chat:guest:ip:{ip}:1d",
                limit=20,
                window_seconds=86400,
                detail_message="Bạn đã dùng hết 20 lượt hỏi miễn phí trong ngày ở chế độ Khách. Vui lòng đăng nhập bằng tài khoản TVU để tiếp tục tra cứu.",
            )
            rate_limiter.check_and_record(
                key="chat:guest:global:1d",
                limit=120,
                window_seconds=86400,
                detail_message="Chế độ Khách đã đạt giới hạn lượt hỏi chung trong ngày nhằm bảo toàn tài nguyên cho sinh viên và giảng viên TVU. Vui lòng đăng nhập bằng tài khoản trường để tiếp tục.",
            )
        return

    role_norm = (user_role or "STUDENT").strip().upper()
    if role_norm == "ADMIN":
        per_min_limit, per_day_limit = 20, 200
    else:
        per_min_limit, per_day_limit = 8, 40

    rate_limiter.check_and_record(
        key=f"chat:user:{user_id}:1m",
        limit=per_min_limit,
        window_seconds=60,
        detail_message="Bạn đang gửi câu hỏi hơi nhanh. Vui lòng chờ vài giây rồi thử lại nhé.",
    )
    if not is_cache_hit:
        rate_limiter.check_and_record(
            key=f"chat:user:{user_id}:1d",
            limit=per_day_limit,
            window_seconds=86400,
            detail_message=f"Tài khoản của bạn đã đạt giới hạn {per_day_limit} lượt hỏi trong ngày. Vui lòng quay lại vào ngày mai.",
        )

