// Quản lý phiên đăng nhập JWT và thông tin hồ sơ người dùng trong localStorage
(function (TVU) {
    const { STORAGE_KEYS } = TVU.config;

    function saveAuthSession(tokenData) {
        localStorage.setItem(STORAGE_KEYS.TOKEN, tokenData.access_token);
        const userInfo = {
            user_id: tokenData.user_id,
            role: tokenData.role || "STUDENT",
            full_name: tokenData.full_name,
            khoa_tuyen_sinh: tokenData.khoa_tuyen_sinh
        };
        localStorage.setItem(STORAGE_KEYS.USER_INFO, JSON.stringify(userInfo));
    }

    function getAccessToken() {
        return localStorage.getItem(STORAGE_KEYS.TOKEN);
    }

    function getUserInfo() {
        const raw = localStorage.getItem(STORAGE_KEYS.USER_INFO);
        if (!raw) return null;
        try {
            return JSON.parse(raw);
        } catch (e) {
            return null;
        }
    }

    function parseJwtPayload(token) {
        if (!token || typeof token !== "string") return null;
        try {
            const parts = token.split(".");
            if (parts.length !== 3) return null;
            const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
            const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
            return JSON.parse(atob(padded));
        } catch (e) {
            return null;
        }
    }

    function isTokenExpired(token) {
        const payload = parseJwtPayload(token || getAccessToken());
        if (!payload) return true;
        if (typeof payload.exp !== "number") return false;
        return Date.now() >= payload.exp * 1000;
    }

    function hasValidSession() {
        const token = getAccessToken();
        const userInfo = getUserInfo();
        return Boolean(token && userInfo && !isTokenExpired(token));
    }

    function getUserRole() {
        const userInfo = getUserInfo();
        if (userInfo && userInfo.role) {
            return userInfo.role;
        }
        const payload = parseJwtPayload(getAccessToken());
        return payload ? (payload.role || null) : null;
    }

    function clearAuthSession() {
        localStorage.removeItem(STORAGE_KEYS.TOKEN);
        localStorage.removeItem(STORAGE_KEYS.USER_INFO);
    }

    TVU.session = {
        saveAuthSession,
        getAccessToken,
        getUserInfo,
        getUserRole,
        isTokenExpired,
        hasValidSession,
        clearAuthSession
    };
})(window.TVU = window.TVU || {});

