// Địa chỉ gốc của Backend FastAPI
const API_BASE_URL = "http://127.0.0.1:8000/api/v1";

// Tên các khóa lưu trong bộ nhớ trình duyệt (localStorage)
const STORAGE_KEYS = {
    TOKEN: "tvubot_access_token",
    USER_INFO: "tvubot_user_info"
};

/**
 * Lưu Token và thông tin sinh viên sau khi đăng nhập thành công
 */
function saveAuthSession(tokenData) {
    localStorage.setItem(STORAGE_KEYS.TOKEN, tokenData.access_token);
    const userInfo = {
        user_id: tokenData.user_id,
        full_name: tokenData.full_name,
        khoa_tuyen_sinh: tokenData.khoa_tuyen_sinh
    };
    localStorage.setItem(STORAGE_KEYS.USER_INFO, JSON.stringify(userInfo));
}

/**
 * Lấy JWT Token hiện tại
 */
function getAccessToken() {
    return localStorage.getItem(STORAGE_KEYS.TOKEN);
}

/**
 * Lấy thông tin hồ sơ sinh viên đã lưu
 */
function getUserInfo() {
    const raw = localStorage.getItem(STORAGE_KEYS.USER_INFO);
    return raw ? JSON.parse(raw) : null;
}

/**
 * Xóa phiên đăng nhập (dùng khi bấm Đăng xuất hoặc Token hết hạn)
 */
function clearAuthSession() {
    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER_INFO);
}

/**
 * Bơm CSS animation cho thanh tiến trình Toast (chỉ tạo 1 lần)
 */
function ensureToastStyles() {
    if (document.getElementById("tvu-toast-style")) return;
    const style = document.createElement("style");
    style.id = "tvu-toast-style";
    style.textContent = `
        @keyframes tvuToastShrink {
            from { width: 100%; }
            to { width: 0%; }
        }
    `;
    document.head.appendChild(style);
}

/**
 * Hiển thị thông báo nổi (Toast Notification) tự code nhẹ nhàng, không phụ thuộc thư viện ngoài
 * @param {string} message - Nội dung thông báo
 * @param {'success' | 'error' | 'warning' | 'info'} type - Loại thông báo
 * @param {number} duration - Thời gian tự đóng (ms)
 */
function showToast(message, type = "info", duration = 3500) {
    ensureToastStyles();

    let container = document.getElementById("toast-container");
    if (!container) {
        container = document.createElement("div");
        container.id = "toast-container";
        container.className = "fixed top-5 right-5 z-[60] flex flex-col gap-2.5 max-w-sm w-[calc(100%-2.5rem)] sm:w-full pointer-events-none";
        document.body.appendChild(container);
    }

    // Giới hạn tối đa 4 toast cùng lúc để không che màn hình
    while (container.children.length >= 4) {
        container.firstElementChild.remove();
    }

    const themeMap = {
        success: {
            border: "border-emerald-200/80",
            iconBg: "bg-emerald-50 text-tvuGreen",
            bar: "bg-tvuGreen",
            svg: `<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>`
        },
        error: {
            border: "border-red-200/80",
            iconBg: "bg-red-50 text-red-600",
            bar: "bg-red-500",
            svg: `<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>`
        },
        warning: {
            border: "border-amber-200/80",
            iconBg: "bg-amber-50 text-amber-600",
            bar: "bg-amber-500",
            svg: `<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m0 3.75h.008v.008H12v-.008zM10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/></svg>`
        },
        info: {
            border: "border-blue-200/80",
            iconBg: "bg-blue-50 text-tvuBlue",
            bar: "bg-tvuBlue",
            svg: `<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M13 16h-1v-4h-1m1-4h.01M12 2a10 10 0 100 20 10 10 0 000-20z"/></svg>`
        }
    };

    const theme = themeMap[type] || themeMap.info;

    const toast = document.createElement("div");
    toast.className = `relative overflow-hidden bg-white border ${theme.border} rounded-2xl shadow-lg p-3.5 pr-9 flex items-start gap-3 pointer-events-auto transition-all duration-300 ease-out transform translate-x-full opacity-0`;

    const iconWrap = document.createElement("div");
    iconWrap.className = `w-7 h-7 rounded-xl ${theme.iconBg} flex items-center justify-center shrink-0 mt-0.5`;
    iconWrap.innerHTML = theme.svg;

    const textEl = document.createElement("div");
    textEl.className = "text-sm font-medium text-slate-800 leading-snug flex-1 pt-0.5 break-words";
    textEl.textContent = message;

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Đóng thông báo");
    closeBtn.className = "absolute top-2.5 right-2.5 p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors";
    closeBtn.innerHTML = `<svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>`;

    const progressBar = document.createElement("div");
    progressBar.className = `absolute bottom-0 left-0 h-1 ${theme.bar} opacity-85`;
    progressBar.style.width = "100%";
    progressBar.style.animation = `tvuToastShrink ${duration}ms linear forwards`;

    toast.appendChild(iconWrap);
    toast.appendChild(textEl);
    toast.appendChild(closeBtn);
    toast.appendChild(progressBar);
    container.appendChild(toast);

    // Kích hoạt hiệu ứng trượt vào
    requestAnimationFrame(() => {
        toast.classList.remove("translate-x-full", "opacity-0");
        toast.classList.add("translate-x-0", "opacity-100");
    });

    let remainingTime = duration;
    let startTime = Date.now();
    let hideTimer = null;
    let isClosed = false;

    const dismissToast = () => {
        if (isClosed) return;
        isClosed = true;
        clearTimeout(hideTimer);
        toast.classList.remove("translate-x-0", "opacity-100");
        toast.classList.add("translate-x-full", "opacity-0");
        setTimeout(() => toast.remove(), 300);
    };

    const startTimer = () => {
        startTime = Date.now();
        hideTimer = setTimeout(dismissToast, remainingTime);
    };

    // Tạm dừng đếm ngược khi di chuột vào
    toast.addEventListener("mouseenter", () => {
        clearTimeout(hideTimer);
        remainingTime -= Date.now() - startTime;
        progressBar.style.animationPlayState = "paused";
    });

    toast.addEventListener("mouseleave", () => {
        if (isClosed) return;
        progressBar.style.animationPlayState = "running";
        startTimer();
    });

    closeBtn.addEventListener("click", dismissToast);
    startTimer();
}

/**
 * Hộp thoại xác nhận (Confirm Dialog) tự code đồng bộ với giao diện TVUCHAT
 * @param {string | object} options - Chuỗi câu hỏi hoặc object cấu hình
 * @returns {Promise<boolean>}
 */
function showConfirm(options = {}) {
    const config = typeof options === "string" ? { message: options } : options;
    const {
        title = "Xác nhận thao tác",
        message = "Bạn có chắc chắn muốn thực hiện thao tác này?",
        confirmText = "Xác nhận",
        cancelText = "Hủy bỏ",
        type = "danger"
    } = config;

    return new Promise((resolve) => {
        const themeMap = {
            danger: {
                iconBg: "bg-red-50 text-red-600",
                btnBg: "bg-red-600 hover:bg-red-700 focus:ring-red-200",
                svg: `<svg class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>`
            },
            warning: {
                iconBg: "bg-amber-50 text-amber-600",
                btnBg: "bg-amber-600 hover:bg-amber-700 focus:ring-amber-200",
                svg: `<svg class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>`
            },
            info: {
                iconBg: "bg-blue-50 text-tvuBlue",
                btnBg: "bg-tvuBlue hover:bg-tvuBlueDark focus:ring-blue-200",
                svg: `<svg class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>`
            }
        };

        const theme = themeMap[type] || themeMap.danger;

        const overlay = document.createElement("div");
        overlay.className = "fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[2px] opacity-0 transition-opacity duration-200";

        const modal = document.createElement("div");
        modal.className = "bg-white w-full max-w-sm rounded-2xl shadow-2xl border border-slate-100 p-6 transform scale-95 opacity-0 transition-all duration-200";
        modal.innerHTML = `
            <div class="flex items-start gap-4">
                <div class="w-11 h-11 rounded-2xl ${theme.iconBg} flex items-center justify-center shrink-0">
                    ${theme.svg}
                </div>
                <div class="flex-1 min-w-0">
                    <h3 class="text-base font-bold text-slate-900 leading-snug"></h3>
                    <p class="text-sm text-slate-600 mt-1.5 leading-relaxed"></p>
                </div>
            </div>
            <div class="mt-6 flex items-center justify-end gap-2.5">
                <button type="button" data-action="cancel"
                    class="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors">
                </button>
                <button type="button" data-action="confirm"
                    class="px-4 py-2 rounded-xl text-sm font-semibold text-white ${theme.btnBg} focus:ring-4 transition-all shadow-xs">
                </button>
            </div>
        `;

        modal.querySelector("h3").textContent = title;
        modal.querySelector("p").textContent = message;
        const cancelBtn = modal.querySelector('[data-action="cancel"]');
        const confirmBtn = modal.querySelector('[data-action="confirm"]');
        cancelBtn.textContent = cancelText;
        confirmBtn.textContent = confirmText;

        overlay.appendChild(modal);
        document.body.appendChild(overlay);

        requestAnimationFrame(() => {
            overlay.classList.remove("opacity-0");
            modal.classList.remove("scale-95", "opacity-0");
            modal.classList.add("scale-100", "opacity-100");
        });

        let resolved = false;
        const cleanup = (result) => {
            if (resolved) return;
            resolved = true;
            document.removeEventListener("keydown", onKeyDown);
            overlay.classList.add("opacity-0");
            modal.classList.remove("scale-100", "opacity-100");
            modal.classList.add("scale-95", "opacity-0");
            setTimeout(() => {
                overlay.remove();
                resolve(result);
            }, 200);
        };

        const onKeyDown = (e) => {
            if (e.key === "Escape") cleanup(false);
        };

        document.addEventListener("keydown", onKeyDown);
        cancelBtn.addEventListener("click", () => cleanup(false));
        confirmBtn.addEventListener("click", () => cleanup(true));
        overlay.addEventListener("click", (e) => {
            if (e.target === overlay) cleanup(false);
        });

        confirmBtn.focus();
    });
}