// Phân hệ quản lý người dùng: xem danh sách, tìm kiếm, lọc vai trò, đổi quyền và khóa/mở khóa tài khoản
(function (TVU) {
    const { API_BASE_URL } = TVU.config;
    const { escapeHtml, adminAuthFetch } = TVU.utils;

    function getRoleLabel(role) {
        if (role === "ADMIN") return "Quản trị viên";
        if (role === "LECTURER") return "Giảng viên";
        return "Sinh viên";
    }

    function renderUsersTable(users) {
        const tbody = document.getElementById("users-tbody");
        if (!tbody) return;

        if (!users || users.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" class="py-8 text-center text-sm text-slate-400">Không tìm thấy tài khoản người dùng phù hợp.</td></tr>`;
            return;
        }

        const currentUser = TVU.session.getUserInfo();
        const currentUserId = currentUser ? String(currentUser.user_id) : "";

        tbody.innerHTML = users.map((user) => {
            const isSelf = currentUserId && String(user.user_id) === currentUserId;
            const isActive = Boolean(user.is_active);
            const khoaDisplay = user.khoa_tuyen_sinh === "ALL"
                ? "Tất cả"
                : (user.khoa_tuyen_sinh || "-");
            const mssvDisplay = user.mssv || "-";
            const disabledAttr = isSelf ? "disabled" : "";
            const selfNote = isSelf ? ` <span class="text-xs font-normal text-slate-400">(Bạn)</span>` : "";

            const roleSelectHtml = `
                <select data-action="change-user-role"
                    data-user-id="${escapeHtml(user.user_id)}"
                    data-user-name="${escapeHtml(user.full_name)}"
                    data-prev-role="${escapeHtml(user.role)}"
                    ${disabledAttr}
                    title="${isSelf ? "Không thể tự thay đổi vai trò của chính mình" : "Đổi vai trò người dùng"}"
                    class="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-700 focus:outline-none focus:border-tvuBlue disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed">
                    <option value="STUDENT" ${user.role === "STUDENT" ? "selected" : ""}>Sinh viên</option>
                    <option value="LECTURER" ${user.role === "LECTURER" ? "selected" : ""}>Giảng viên</option>
                    <option value="ADMIN" ${user.role === "ADMIN" ? "selected" : ""}>Quản trị viên</option>
                </select>
            `;

            const statusSwitchHtml = `
                <button type="button" role="switch" aria-checked="${isActive ? "true" : "false"}"
                    data-action="toggle-user-status"
                    data-user-id="${escapeHtml(user.user_id)}"
                    data-user-name="${escapeHtml(user.full_name)}"
                    data-next-active="${isActive ? "false" : "true"}"
                    ${disabledAttr}
                    title="${isSelf ? "Không thể tự khóa tài khoản đang đăng nhập" : (isActive ? "Nhấn để khóa tài khoản" : "Nhấn để mở khóa tài khoản")}"
                    class="inline-flex items-center gap-2.5 text-left transition-opacity ${isSelf ? "opacity-60 cursor-not-allowed" : "group cursor-pointer"}">
                    <span class="w-8 h-[18px] rounded-full p-0.5 flex items-center transition-colors ${isActive ? "bg-emerald-600" : "bg-slate-300"}">
                        <span class="w-3.5 h-3.5 rounded-full bg-white shadow-sm transition-transform ${isActive ? "translate-x-3.5" : "translate-x-0"}"></span>
                    </span>
                    <span class="text-sm ${isActive ? "text-slate-700" : "text-slate-500"} ${isSelf ? "" : "group-hover:text-slate-900"} transition-colors">
                        ${isActive ? "Hoạt động" : "Đã khóa"}
                    </span>
                </button>
            `;

            return `
                <tr class="hover:bg-slate-50/80 transition-colors">
                    <td class="py-3.5 pl-4 pr-3 align-middle">
                        <div class="font-medium text-slate-900 leading-snug">${escapeHtml(user.full_name)}${selfNote}</div>
                        <div class="text-xs text-slate-500 mt-0.5">${escapeHtml(user.email)}</div>
                    </td>
                    <td class="py-3.5 px-3 text-slate-700 whitespace-nowrap align-middle tabular-nums">${escapeHtml(mssvDisplay)}</td>
                    <td class="py-3.5 px-3 text-slate-700 whitespace-nowrap align-middle">${escapeHtml(khoaDisplay)}</td>
                    <td class="py-3.5 px-3 whitespace-nowrap align-middle">${roleSelectHtml}</td>
                    <td class="py-3.5 pl-3 pr-4 whitespace-nowrap align-middle">${statusSwitchHtml}</td>
                </tr>
            `;
        }).join("");
    }

    function filterAdminUsers() {
        const allUsers = TVU.adminState.adminUsersList || [];
        const searchInput = document.getElementById("users-search-input");
        const roleFilter = document.getElementById("users-role-filter");
        const countLabel = document.getElementById("users-count-label");

        const keyword = (searchInput ? searchInput.value : "").trim().toLowerCase();
        const roleVal = roleFilter ? roleFilter.value : "ALL";

        const filtered = allUsers.filter((user) => {
            if (roleVal !== "ALL" && user.role !== roleVal) {
                return false;
            }
            if (!keyword) return true;

            const khoaLabel = user.khoa_tuyen_sinh === "ALL" ? "tất cả" : (user.khoa_tuyen_sinh || "");
            return (
                (user.full_name && user.full_name.toLowerCase().includes(keyword)) ||
                (user.email && user.email.toLowerCase().includes(keyword)) ||
                (user.mssv && user.mssv.toLowerCase().includes(keyword)) ||
                (user.khoa_tuyen_sinh && user.khoa_tuyen_sinh.toLowerCase().includes(keyword)) ||
                khoaLabel.toLowerCase().includes(keyword)
            );
        });

        if (countLabel) {
            countLabel.textContent = (keyword || roleVal !== "ALL")
                ? `${filtered.length}/${allUsers.length}`
                : String(allUsers.length);
        }

        renderUsersTable(filtered);
    }

    async function loadAdminUsers() {
        const state = TVU.adminState;
        const tbody = document.getElementById("users-tbody");
        if (!tbody) return;

        try {
            const res = await adminAuthFetch(`${API_BASE_URL}/admin/users`);
            const users = await res.json();

            if (!res.ok) {
                tbody.innerHTML = `<tr><td colspan="5" class="py-8 text-center text-sm text-red-600">${escapeHtml(users.detail || "Không thể tải danh sách người dùng.")}</td></tr>`;
                return;
            }

            state.adminUsersList = Array.isArray(users) ? users : [];
            state.usersLoaded = true;
            filterAdminUsers();
        } catch (error) {
            if (error.message !== "Unauthorized" && error.message !== "Forbidden") {
                console.error(error);
                tbody.innerHTML = `<tr><td colspan="5" class="py-8 text-center text-sm text-red-600">Lỗi kết nối API danh sách người dùng.</td></tr>`;
            }
        }
    }

    async function toggleUserActiveStatus(userId, userName, nextActive) {
        const isLocking = !nextActive;
        const confirmed = await TVU.ui.showConfirm({
            title: isLocking ? "Khóa tài khoản người dùng?" : "Mở khóa tài khoản?",
            message: isLocking
                ? `Tài khoản "${userName}" sẽ bị vô hiệu hóa và không thể đăng nhập cho tới khi được mở khóa lại.`
                : `Khôi phục quyền đăng nhập cho tài khoản "${userName}".`,
            confirmText: isLocking ? "Khóa tài khoản" : "Mở khóa",
            cancelText: "Hủy",
            type: isLocking ? "warning" : "info"
        });
        if (!confirmed) return;

        // Cập nhật lạc quan: trượt công tắc khóa/mở khóa ngay lập tức
        const usersList = TVU.adminState.adminUsersList || [];
        const targetUser = usersList.find((u) => String(u.user_id) === String(userId));
        const prevActive = targetUser ? Boolean(targetUser.is_active) : null;
        if (targetUser) {
            targetUser.is_active = Boolean(nextActive);
            filterAdminUsers();
        }

        try {
            const res = await adminAuthFetch(`${API_BASE_URL}/admin/users/${encodeURIComponent(userId)}/status`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ is_active: nextActive })
            });
            const data = await res.json();

            if (!res.ok) {
                if (targetUser && prevActive !== null) {
                    targetUser.is_active = prevActive;
                    filterAdminUsers();
                }
                TVU.ui.showToast(data.detail || "Không thể cập nhật trạng thái tài khoản.", "error");
                return;
            }

            TVU.ui.showToast(data.message || "Đã cập nhật trạng thái tài khoản.", "success");
        } catch (error) {
            if (targetUser && prevActive !== null) {
                targetUser.is_active = prevActive;
                filterAdminUsers();
            }
            if (error.message !== "Unauthorized" && error.message !== "Forbidden") {
                console.error(error);
                TVU.ui.showToast("Lỗi kết nối khi cập nhật trạng thái tài khoản.", "error");
            }
        }
    }

    async function handleUserRoleChange(selectEl) {
        if (!selectEl) return;
        const userId = selectEl.dataset.userId;
        const userName = selectEl.dataset.userName || "tài khoản này";
        const prevRole = selectEl.dataset.prevRole;
        const newRole = selectEl.value;

        if (!userId || newRole === prevRole) return;

        const confirmed = await TVU.ui.showConfirm({
            title: "Thay đổi vai trò tài khoản?",
            message: `Chuyển quyền của "${userName}" từ ${getRoleLabel(prevRole)} sang ${getRoleLabel(newRole)}?`,
            confirmText: "Cập nhật",
            cancelText: "Hủy",
            type: newRole === "ADMIN" ? "warning" : "info"
        });

        if (!confirmed) {
            selectEl.value = prevRole;
            return;
        }

        // Cập nhật lạc quan: lưu vai trò mới trong state và cập nhật bảng ngay
        const usersList = TVU.adminState.adminUsersList || [];
        const targetUser = usersList.find((u) => String(u.user_id) === String(userId));
        if (targetUser) {
            targetUser.role = newRole;
            filterAdminUsers();
        } else {
            selectEl.dataset.prevRole = newRole;
        }

        try {
            const res = await adminAuthFetch(`${API_BASE_URL}/admin/users/${encodeURIComponent(userId)}/role`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ role: newRole })
            });
            const data = await res.json();

            if (!res.ok) {
                if (targetUser) {
                    targetUser.role = prevRole;
                    filterAdminUsers();
                } else {
                    selectEl.value = prevRole;
                    selectEl.dataset.prevRole = prevRole;
                }
                TVU.ui.showToast(data.detail || "Không thể thay đổi vai trò.", "error");
                return;
            }

            TVU.ui.showToast(data.message || "Đã cập nhật vai trò người dùng.", "success");
        } catch (error) {
            if (targetUser) {
                targetUser.role = prevRole;
                filterAdminUsers();
            } else {
                selectEl.value = prevRole;
                selectEl.dataset.prevRole = prevRole;
            }
            if (error.message !== "Unauthorized" && error.message !== "Forbidden") {
                console.error(error);
                TVU.ui.showToast("Lỗi kết nối khi thay đổi vai trò.", "error");
            }
        }
    }

    function initUsersEvents() {
        const searchInput = document.getElementById("users-search-input");
        if (searchInput) {
            searchInput.addEventListener("input", filterAdminUsers);
        }

        const roleFilter = document.getElementById("users-role-filter");
        if (roleFilter) {
            roleFilter.addEventListener("change", filterAdminUsers);
        }

        const tbody = document.getElementById("users-tbody");
        if (tbody) {
            tbody.addEventListener("click", (e) => {
                const toggleBtn = e.target.closest('[data-action="toggle-user-status"]');
                if (!toggleBtn || toggleBtn.disabled) return;
                toggleUserActiveStatus(
                    toggleBtn.dataset.userId,
                    toggleBtn.dataset.userName,
                    toggleBtn.dataset.nextActive === "true"
                );
            });

            tbody.addEventListener("change", (e) => {
                const roleSelect = e.target.closest('[data-action="change-user-role"]');
                if (roleSelect) {
                    handleUserRoleChange(roleSelect);
                }
            });
        }
    }

    TVU.adminUsers = {
        loadAdminUsers,
        filterAdminUsers,
        toggleUserActiveStatus,
        handleUserRoleChange,
        initUsersEvents
    };
})(window.TVU = window.TVU || {});

