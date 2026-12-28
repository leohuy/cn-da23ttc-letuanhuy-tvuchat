// Khởi tạo trang Quản trị, kiểm tra phân quyền ADMIN và điều phối chuyển tab
(function (TVU) {
    const { API_BASE_URL } = TVU.config;
    const { refreshLucideIcons, adminAuthFetch } = TVU.utils;

    TVU.adminState = {
        lastAnalyticsData: null,
        topicAnalyticsList: [],
        selectedTopicId: null,
        topicBarChartInstance: null,
        knowledgeGapsList: [],
        knowledgeGapsCount: 0,
        analyticsDirty: false,
        adminDocumentsList: [],
        selectedChunkVersionId: null,
        currentChunksData: [],
        adminUsersList: [],
        usersLoaded: false
    };

    function toggleAdminSidebar() {
        const sidebar = document.getElementById("admin-sidebar");
        const backdrop = document.getElementById("admin-sidebar-backdrop");
        if (sidebar) sidebar.classList.toggle("-translate-x-full");
        if (backdrop) backdrop.classList.toggle("hidden");
    }

    function closeAdminSidebarOnMobile() {
        if (window.innerWidth >= 1024) return;
        const sidebar = document.getElementById("admin-sidebar");
        const backdrop = document.getElementById("admin-sidebar-backdrop");
        if (sidebar && !sidebar.classList.contains("-translate-x-full")) {
            sidebar.classList.add("-translate-x-full");
        }
        if (backdrop && !backdrop.classList.contains("hidden")) {
            backdrop.classList.add("hidden");
        }
    }

    function handleAdminLogout() {
        TVU.session.clearAuthSession();
        window.location.href = "../index.html";
    }

    function switchAdminTab(tabName) {
        const sections = ["analytics", "documents", "chunks", "users"];
        const titles = {
            analytics: "Thống kê chủ đề tra cứu",
            documents: "Quản lý văn bản quy chế",
            chunks: "Kiểm tra đoạn văn bản",
            users: "Quản lý người dùng"
        };

        if (!titles[tabName]) return;

        sections.forEach((sec) => {
            const sectionEl = document.getElementById(`section-${sec}`);
            const navEl = document.getElementById(`nav-${sec}`);
            const navIcon = navEl ? navEl.querySelector("i, svg") : null;

            if (sec === tabName) {
                if (sectionEl) sectionEl.classList.remove("hidden");
                if (navEl) {
                    navEl.classList.add("bg-slate-800", "text-white", "border-l-2", "border-tvuGreen", "font-semibold");
                    navEl.classList.remove("text-slate-300", "font-medium");
                }
                if (navIcon) {
                    navIcon.classList.add("text-emerald-400");
                    navIcon.classList.remove("text-slate-400");
                }
            } else {
                if (sectionEl) sectionEl.classList.add("hidden");
                if (navEl) {
                    navEl.classList.remove("bg-slate-800", "text-white", "border-l-2", "border-tvuGreen", "font-semibold");
                    navEl.classList.add("text-slate-300", "font-medium");
                }
                if (navIcon) {
                    navIcon.classList.remove("text-emerald-400");
                    navIcon.classList.add("text-slate-400");
                }
            }
        });

        const titleEl = document.getElementById("admin-page-title");
        if (titleEl) titleEl.textContent = titles[tabName];

        if (window.location.hash !== `#${tabName}`) {
            history.replaceState(null, "", `#${tabName}`);
        }

        const state = TVU.adminState;
        if (tabName === "chunks" && !state.selectedChunkVersionId && TVU.adminChunks) {
            if (state.adminDocumentsList.length > 0) {
                const firstDoc = state.adminDocumentsList[0];
                TVU.adminChunks.inspectDocumentChunks(firstDoc.version_id, firstDoc.decision_number, false);
            } else if (TVU.adminDocuments) {
                TVU.adminDocuments.loadAdminDocuments().then(() => {
                    if (state.adminDocumentsList.length > 0 && !state.selectedChunkVersionId) {
                        const firstDoc = state.adminDocumentsList[0];
                        TVU.adminChunks.inspectDocumentChunks(firstDoc.version_id, firstDoc.decision_number, false);
                    }
                });
            }
        }

        if (tabName === "analytics" && state.analyticsDirty && TVU.adminAnalytics) {
            state.analyticsDirty = false;
            TVU.adminAnalytics.loadTopicAnalytics();
        }

        if (tabName === "users" && !state.usersLoaded && TVU.adminUsers) {
            TVU.adminUsers.loadAdminUsers();
        }

        const filterEl = document.getElementById("analytics-filters");
        if (filterEl) {
            filterEl.style.display = tabName === "analytics" ? "flex" : "none";
        }

        closeAdminSidebarOnMobile();
    }

    function bindShellEvents() {
        document.querySelectorAll('[data-action="toggle-admin-sidebar"]').forEach((el) => {
            el.addEventListener("click", () => toggleAdminSidebar());
        });

        document.querySelectorAll("[data-switch-tab]").forEach((el) => {
            el.addEventListener("click", () => {
                switchAdminTab(el.dataset.switchTab);
                if (el.dataset.openUpload === "true" && TVU.adminDocuments && TVU.adminDocuments.openUploadModal) {
                    TVU.adminDocuments.openUploadModal();
                }
            });
        });

        const logoutBtn = document.getElementById("btn-admin-logout");
        if (logoutBtn) {
            logoutBtn.addEventListener("click", () => handleAdminLogout());
        }
    }

    document.addEventListener("DOMContentLoaded", async () => {
        const token = TVU.session.getAccessToken();
        let userInfo = TVU.session.getUserInfo();

        if (!token || !userInfo || TVU.session.isTokenExpired(token)) {
            TVU.session.clearAuthSession();
            window.location.replace("../index.html");
            return;
        }

        if (TVU.session.getUserRole() !== "ADMIN") {
            window.location.replace("../chat.html");
            return;
        }

        try {
            const meRes = await adminAuthFetch(`${API_BASE_URL}/auth/me`);
            if (!meRes.ok) {
                TVU.ui.showToast("Không thể xác minh quyền quản trị. Vui lòng đăng nhập lại.", "error");
                TVU.session.clearAuthSession();
                setTimeout(() => {
                    window.location.replace("../index.html");
                }, 800);
                return;
            }
            const meData = await meRes.json();
            if (meData.role !== "ADMIN") {
                TVU.session.saveAuthSession({
                    access_token: token,
                    user_id: meData.user_id || userInfo.user_id,
                    role: meData.role,
                    full_name: meData.full_name || userInfo.full_name,
                    khoa_tuyen_sinh: meData.khoa_tuyen_sinh || userInfo.khoa_tuyen_sinh
                });
                TVU.ui.showToast("Bạn không có quyền truy cập trang Quản trị.", "error");
                setTimeout(() => {
                    window.location.replace("../chat.html");
                }, 800);
                return;
            }
            userInfo = { ...userInfo, full_name: meData.full_name || userInfo.full_name, role: meData.role };
        } catch (e) {
            if (e.message === "Unauthorized" || e.message === "Forbidden") {
                return;
            }
            TVU.ui.showToast("Lỗi kết nối máy chủ khi xác minh quyền Quản trị.", "error");
            return;
        }

        const adminFullNameEl = document.getElementById("admin-fullname");
        if (adminFullNameEl && userInfo.full_name) {
            adminFullNameEl.textContent = userInfo.full_name;
        }

        bindShellEvents();
        if (TVU.adminAnalytics) TVU.adminAnalytics.initAnalyticsEvents();
        if (TVU.adminReport) TVU.adminReport.initReportEvents();
        if (TVU.adminDocuments) TVU.adminDocuments.initDocumentsEvents();
        if (TVU.adminChunks) TVU.adminChunks.initChunksEvents();
        if (TVU.adminUsers) TVU.adminUsers.initUsersEvents();

        refreshLucideIcons();

        await Promise.all([
            TVU.adminAnalytics ? TVU.adminAnalytics.loadTopicAnalytics() : Promise.resolve(),
            TVU.adminDocuments ? TVU.adminDocuments.loadAdminDocuments() : Promise.resolve()
        ]);

        const validTabs = ["analytics", "documents", "chunks", "users"];
        const initialTab = window.location.hash.replace("#", "").trim();
        if (validTabs.includes(initialTab) && initialTab !== "analytics") {
            switchAdminTab(initialTab);
        }

        window.addEventListener("hashchange", () => {
            const nextTab = window.location.hash.replace("#", "").trim();
            if (validTabs.includes(nextTab)) {
                switchAdminTab(nextTab);
            }
        });
    });

    TVU.admin = {
        switchAdminTab,
        toggleAdminSidebar,
        handleAdminLogout
    };
})(window.TVU = window.TVU || {});
