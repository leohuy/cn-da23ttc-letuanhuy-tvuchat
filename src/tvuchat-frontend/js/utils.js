// Các hàm tiện ích DOM và gọi HTTP API dùng chung cho toàn bộ phân hệ
(function (TVU) {
    function escapeHtml(str) {
        if (str === null || str === undefined) return "";
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    function refreshLucideIcons() {
        if (window.lucide && typeof window.lucide.createIcons === "function") {
            window.lucide.createIcons();
        }
    }

    let isAuthRedirecting = false;

    async function authFetch(url, options = {}, isGuestMode = false) {
        const token = isGuestMode ? null : TVU.session.getAccessToken();
        const headers = { ...options.headers };
        if (token) {
            headers["Authorization"] = `Bearer ${token}`;
        }

        const response = await fetch(url, { ...options, headers });

        if (response.status === 401 && !isGuestMode) {
            if (!isAuthRedirecting) {
                isAuthRedirecting = true;
                if (TVU.ui && TVU.ui.showToast) {
                    TVU.ui.showToast("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", "error");
                }
                TVU.session.clearAuthSession();
                setTimeout(() => {
                    window.location.href = "index.html";
                }, 1000);
            }
            throw new Error("Unauthorized");
        }

        return response;
    }

    async function adminAuthFetch(url, options = {}) {
        const token = TVU.session.getAccessToken();
        const headers = { ...options.headers };
        if (token) {
            headers["Authorization"] = `Bearer ${token}`;
        }

        const response = await fetch(url, { ...options, headers });

        if (response.status === 401) {
            if (!isAuthRedirecting) {
                isAuthRedirecting = true;
                if (TVU.ui && TVU.ui.showToast) {
                    TVU.ui.showToast("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", "error");
                }
                TVU.session.clearAuthSession();
                setTimeout(() => {
                    window.location.href = "../index.html";
                }, 1000);
            }
            throw new Error("Unauthorized");
        }

        if (response.status === 403) {
            if (!isAuthRedirecting) {
                isAuthRedirecting = true;
                if (TVU.ui && TVU.ui.showToast) {
                    TVU.ui.showToast("Bạn không có quyền truy cập trang Quản trị.", "error");
                }
                setTimeout(() => {
                    window.location.replace("../chat.html");
                }, 800);
            }
            throw new Error("Forbidden");
        }

        return response;
    }

    TVU.utils = {
        escapeHtml,
        refreshLucideIcons,
        authFetch,
        adminAuthFetch
    };
})(window.TVU = window.TVU || {});

