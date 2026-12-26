// Khởi tạo namespace toàn cục duy nhất của hệ thống và các hằng số cấu hình
(function (global) {
    const TVU = (global.TVU = global.TVU || {});

    function resolveApiBaseUrl() {
        if (global.TVU_API_BASE_URL) {
            return String(global.TVU_API_BASE_URL).replace(/\/+$/, "");
        }
        const loc = global.location;
        if (!loc || loc.protocol === "file:" || loc.hostname === "localhost" || loc.hostname === "127.0.0.1") {
            return "http://127.0.0.1:8000/api/v1";
        }
        return `${loc.origin}/api/v1`;
    }

    TVU.config = {
        API_BASE_URL: resolveApiBaseUrl(),
        STORAGE_KEYS: {
            TOKEN: "tvubot_access_token",
            USER_INFO: "tvubot_user_info"
        }
    };
})(window);
