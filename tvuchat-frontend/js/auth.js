// Kiểm tra nếu đã đăng nhập từ trước thì chuyển thẳng vào trang Chat
document.addEventListener("DOMContentLoaded", () => {
    if (getAccessToken()) {
        window.location.href = "chat.html";
    }
});

/**
 * Chuyển đổi qua lại giữa Tab Đăng nhập và Đăng ký
 */
function switchAuthTab(tabName) {
    const loginForm = document.getElementById("login-form");
    const registerForm = document.getElementById("register-form");
    const tabLogin = document.getElementById("tab-login");
    const tabRegister = document.getElementById("tab-register");

    if (tabName === "login") {
        loginForm.classList.remove("hidden");
        registerForm.classList.add("hidden");

        tabLogin.classList.add("border-tvuGreen", "text-tvuBlue");
        tabLogin.classList.remove("border-transparent", "text-slate-400");

        tabRegister.classList.remove("border-tvuGreen", "text-tvuBlue");
        tabRegister.classList.add("border-transparent", "text-slate-400");
    } else {
        loginForm.classList.add("hidden");
        registerForm.classList.remove("hidden");

        tabRegister.classList.add("border-tvuGreen", "text-tvuBlue");
        tabRegister.classList.remove("border-transparent", "text-slate-400");

        tabLogin.classList.remove("border-tvuGreen", "text-tvuBlue");
        tabLogin.classList.add("border-transparent", "text-slate-400");
    }
}

/**
 * Ẩn / Hiện mật khẩu trong ô input
 */
function togglePasswordVisibility(inputId) {
    const input = document.getElementById(inputId);
    const btn = input.nextElementSibling;
    if (input.type === "password") {
        input.type = "text";
        btn.textContent = "Ẩn";
    } else {
        input.type = "password";
        btn.textContent = "Hiện";
    }
}

/**
 * XỬ LÝ SỰ KIỆN ĐĂNG KÝ TÀI KHOẢN
 */
document.getElementById("register-form").addEventListener("submit", async (e) => {
    e.preventDefault();

    const btnSubmit = document.getElementById("btn-register-submit");
    const originalText = btnSubmit.innerHTML;
    btnSubmit.disabled = true;
    btnSubmit.innerHTML = `<span>Đang khởi tạo hồ sơ...</span>`;

    // Thu thập dữ liệu khớp với RegisterRequest Schema của FastAPI
    const payload = {
        mssv: document.getElementById("reg-mssv").value.trim(),
        full_name: document.getElementById("reg-fullname").value.trim(),
        khoa_tuyen_sinh: document.getElementById("reg-khoa").value,
        nganh_hoc: document.getElementById("reg-nganh").value.trim(),
        email: document.getElementById("reg-email").value.trim(),
        password: document.getElementById("reg-password").value
    };

    try {
        const response = await fetch(`${API_BASE_URL}/auth/register`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(payload)
        });

        const data = await response.json();

        if (!response.ok) {
            // Lấy thông báo lỗi chi tiết từ FastAPI (HTTPException)
            const errorMsg = typeof data.detail === "string"
                ? data.detail
                : "Dữ liệu đăng ký chưa hợp lệ. Vui lòng kiểm tra lại Email/MSSV.";
            showToast(errorMsg, "error");
            return;
        }

        // Đăng ký thành công -> Chuyển sang Tab Đăng nhập & điền sẵn MSSV/Email
        showToast(`Đăng ký thành công cho sinh viên ${data.full_name}! Hãy đăng nhập.`, "success");
        document.getElementById("register-form").reset();
        switchAuthTab("login");
        document.getElementById("login-identifier").value = payload.mssv;
        document.getElementById("login-password").focus();

    } catch (error) {
        console.error("Lỗi kết nối Register:", error);
        showToast("Không thể kết nối đến máy chủ Backend. Hãy kiểm tra Uvicorn đã chạy chưa!", "error");
    } finally {
        btnSubmit.disabled = false;
        btnSubmit.innerHTML = originalText;
    }
});

/**
 * XỬ LÝ SỰ KIỆN ĐĂNG NHẬP
 */
document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();

    const btnSubmit = document.getElementById("btn-login-submit");
    const originalText = btnSubmit.innerHTML;
    btnSubmit.disabled = true;
    btnSubmit.innerHTML = `<span>Đang xác thực...</span>`;

    const identifier = document.getElementById("login-identifier").value.trim();
    const password = document.getElementById("login-password").value;

    // FastAPI /auth/login yêu cầu định dạng JSON (LoginRequest: email_or_mssv, password)
    const payload = {
        email_or_mssv: identifier,
        password: password
    };

    try {
        const response = await fetch(`${API_BASE_URL}/auth/login`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(payload)
        });

        const data = await response.json();

        if (!response.ok) {
            const errorMsg = data.detail || "Sai thông tin tài khoản hoặc mật khẩu.";
            showToast(errorMsg, "error");
            return;
        }

        // Lưu JWT Token & Thông tin sinh viên vào localStorage
        saveAuthSession(data);
        showToast(`Xin chào ${data.full_name} (${data.khoa_tuyen_sinh})!`, "success");

        // Chuyển hướng sang màn hình Chat chính sau 0.6 giây
        setTimeout(() => {
            window.location.href = "chat.html";
        }, 600);

    } catch (error) {
        console.error("Lỗi kết nối Login:", error);
        showToast("Lỗi kết nối tới server Backend (127.0.0.1:8000).", "error");
    } finally {
        btnSubmit.disabled = false;
        btnSubmit.innerHTML = originalText;
    }
});