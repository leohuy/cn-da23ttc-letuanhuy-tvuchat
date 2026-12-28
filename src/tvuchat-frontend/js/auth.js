// Xử lý nghiệp vụ trang Đăng nhập và Đăng ký tài khoản
(function (TVU) {
    const { API_BASE_URL } = TVU.config;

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

    function togglePasswordVisibility(inputId, btnEl) {
        const input = document.getElementById(inputId);
        if (!input) return;
        if (input.type === "password") {
            input.type = "text";
            btnEl.textContent = "Ẩn";
        } else {
            input.type = "password";
            btnEl.textContent = "Hiện";
        }
    }

    function handleAccountTypeChange(accountType) {
        const mssvWrap = document.getElementById("reg-mssv-wrap");
        const fullnameWrap = document.getElementById("reg-fullname-wrap");
        const studentExtra = document.getElementById("reg-student-extra");
        const mssvInput = document.getElementById("reg-mssv");
        const khoaSelect = document.getElementById("reg-khoa");
        const nganhInput = document.getElementById("reg-nganh");
        const emailLabel = document.getElementById("reg-email-label");
        const emailInput = document.getElementById("reg-email");

        const isLecturer = accountType === "LECTURER";
        if (mssvWrap) mssvWrap.classList.toggle("hidden", isLecturer);
        if (studentExtra) studentExtra.classList.toggle("hidden", isLecturer);
        if (fullnameWrap) fullnameWrap.classList.toggle("sm:col-span-2", isLecturer);

        if (mssvInput) mssvInput.required = !isLecturer;
        if (khoaSelect) khoaSelect.required = !isLecturer;
        if (nganhInput) nganhInput.required = !isLecturer;

        if (emailLabel) {
            emailLabel.textContent = isLecturer ? "Email giảng viên *" : "Email sinh viên *";
        }
        if (emailInput) {
            emailInput.placeholder = isLecturer ? "giangvien@tvu.edu.vn" : "110123105@st.tvu.edu.vn";
        }
    }

    async function handleRegisterSubmit(e) {
        e.preventDefault();

        const accountTypeEl = document.querySelector('input[name="reg-account-type"]:checked');
        const accountType = accountTypeEl ? accountTypeEl.value : "STUDENT";
        const email = document.getElementById("reg-email").value.trim().toLowerCase();
        const passwordEl = document.getElementById("reg-password");
        const confirmPasswordEl = document.getElementById("reg-password-confirm");
        const password = passwordEl ? passwordEl.value : "";
        const confirmPassword = confirmPasswordEl ? confirmPasswordEl.value : "";

        if (accountType === "LECTURER" && !email.endsWith("@tvu.edu.vn")) {
            TVU.ui.showToast("Tài khoản Giảng viên bắt buộc dùng email @tvu.edu.vn.", "error");
            document.getElementById("reg-email").focus();
            return;
        }
        if (accountType === "STUDENT" && !email.endsWith("@st.tvu.edu.vn")) {
            TVU.ui.showToast("Tài khoản Sinh viên bắt buộc dùng email @st.tvu.edu.vn.", "error");
            document.getElementById("reg-email").focus();
            return;
        }

        if (password.length < 6) {
            TVU.ui.showToast("Mật khẩu phải có ít nhất 6 ký tự.", "error");
            if (passwordEl) passwordEl.focus();
            return;
        }

        if (password !== confirmPassword) {
            TVU.ui.showToast("Mật khẩu nhập lại không khớp. Vui lòng kiểm tra lại.", "error");
            if (confirmPasswordEl) {
                confirmPasswordEl.classList.add("border-red-500");
                confirmPasswordEl.focus();
            }
            return;
        }

        const btnSubmit = document.getElementById("btn-register-submit");
        const originalText = btnSubmit.innerHTML;
        btnSubmit.disabled = true;
        btnSubmit.innerHTML = `<span>Đang khởi tạo hồ sơ...</span>`;

        const payload = {
            account_type: accountType,
            mssv: accountType === "STUDENT" ? document.getElementById("reg-mssv").value.trim() : null,
            full_name: document.getElementById("reg-fullname").value.trim(),
            khoa_tuyen_sinh: accountType === "STUDENT" ? document.getElementById("reg-khoa").value : "ALL",
            nganh_hoc: accountType === "STUDENT" ? document.getElementById("reg-nganh").value.trim() : "Giảng viên TVU",
            email: email,
            password: document.getElementById("reg-password").value
        };

        try {
            const response = await fetch(`${API_BASE_URL}/auth/register`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });

            const data = await response.json();

            if (!response.ok) {
                const errorMsg = typeof data.detail === "string"
                    ? data.detail
                    : "Dữ liệu đăng ký chưa hợp lệ. Vui lòng kiểm tra lại Email hoặc MSSV.";
                TVU.ui.showToast(errorMsg, "error");
                return;
            }

            TVU.ui.showToast(`Đã tạo tài khoản cho ${data.full_name}. Vui lòng đăng nhập.`, "success");
            document.getElementById("register-form").reset();
            handleAccountTypeChange("STUDENT");
            switchAuthTab("login");
            document.getElementById("login-identifier").value = payload.mssv || payload.email;
            document.getElementById("login-password").focus();
        } catch (error) {
            console.error("Lỗi kết nối Register:", error);
            TVU.ui.showToast("Không thể kết nối đến máy chủ. Vui lòng kiểm tra lại dịch vụ Backend.", "error");
        } finally {
            btnSubmit.disabled = false;
            btnSubmit.innerHTML = originalText;
        }
    }

    async function handleLoginSubmit(e) {
        e.preventDefault();

        const btnSubmit = document.getElementById("btn-login-submit");
        const originalText = btnSubmit.innerHTML;
        btnSubmit.disabled = true;
        btnSubmit.innerHTML = `<span>Đang xác thực...</span>`;

        const payload = {
            email_or_mssv: document.getElementById("login-identifier").value.trim(),
            password: document.getElementById("login-password").value
        };

        try {
            const response = await fetch(`${API_BASE_URL}/auth/login`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });

            const data = await response.json();

            if (!response.ok) {
                TVU.ui.showToast(data.detail || "Sai thông tin tài khoản hoặc mật khẩu.", "error");
                return;
            }

            TVU.session.saveAuthSession(data);
            const isAdmin = data.role === "ADMIN";
            const greeting = isAdmin
                ? `Đã đăng nhập tài khoản quản trị ${data.full_name}.`
                : `Đã đăng nhập: ${data.full_name}.`;
            TVU.ui.showToast(greeting, "success");

            setTimeout(() => {
                window.location.href = isAdmin ? "admin/index.html" : "chat.html";
            }, 600);
        } catch (error) {
            console.error("Lỗi kết nối Login:", error);
            TVU.ui.showToast("Lỗi kết nối tới máy chủ Backend.", "error");
        } finally {
            btnSubmit.disabled = false;
            btnSubmit.innerHTML = originalText;
        }
    }

    document.addEventListener("DOMContentLoaded", () => {
        if (TVU.session.hasValidSession()) {
            const role = TVU.session.getUserRole();
            window.location.href = role === "ADMIN" ? "admin/index.html" : "chat.html";
            return;
        }
        // Dọn dẹp phiên cũ nếu token hết hạn hoặc thiếu hồ sơ người dùng (tránh vòng lặp redirect)
        if (TVU.session.getAccessToken() || TVU.session.getUserInfo()) {
            TVU.session.clearAuthSession();
        }

        document.querySelectorAll("[data-auth-tab]").forEach((btn) => {
            btn.addEventListener("click", () => switchAuthTab(btn.dataset.authTab));
        });

        document.querySelectorAll("[data-toggle-password]").forEach((btn) => {
            btn.addEventListener("click", () => togglePasswordVisibility(btn.dataset.togglePassword, btn));
        });

        document.querySelectorAll('input[name="reg-account-type"]').forEach((radio) => {
            radio.addEventListener("change", () => handleAccountTypeChange(radio.value));
        });

        const registerForm = document.getElementById("register-form");
        if (registerForm) registerForm.addEventListener("submit", handleRegisterSubmit);

        const confirmPasswordEl = document.getElementById("reg-password-confirm");
        if (confirmPasswordEl) {
            confirmPasswordEl.addEventListener("input", () => {
                confirmPasswordEl.classList.remove("border-red-500");
            });
        }

        const loginForm = document.getElementById("login-form");
        if (loginForm) loginForm.addEventListener("submit", handleLoginSubmit);
    });
})(window.TVU = window.TVU || {});
