// Phân hệ quản lý văn bản quy chế: bảng danh sách toàn chiều rộng, lọc tìm kiếm và hộp thoại tải PDF
(function (TVU) {
    const { API_BASE_URL } = TVU.config;
    const { escapeHtml, adminAuthFetch } = TVU.utils;

    let isUploading = false;

    function handleDocKhoaChange(changedCheckbox) {
        const group = document.getElementById("doc-khoa-group");
        if (!group || !changedCheckbox) return;

        const allCheckbox = group.querySelector('input[name="doc-khoa"][value="ALL"]');
        const specificCheckboxes = Array.from(
            group.querySelectorAll('input[name="doc-khoa"]:not([value="ALL"])')
        );

        if (changedCheckbox.value === "ALL" && changedCheckbox.checked) {
            specificCheckboxes.forEach((cb) => {
                cb.checked = false;
            });
            return;
        }

        if (changedCheckbox.value !== "ALL" && changedCheckbox.checked && allCheckbox) {
            allCheckbox.checked = false;
        }

        const anyChecked = Array.from(group.querySelectorAll('input[name="doc-khoa"]')).some(
            (cb) => cb.checked
        );
        if (!anyChecked && allCheckbox) {
            allCheckbox.checked = true;
        }
    }

    function getSelectedKhoaArray() {
        const checked = Array.from(
            document.querySelectorAll('#doc-khoa-group input[name="doc-khoa"]:checked')
        ).map((cb) => cb.value.trim().toUpperCase());

        if (checked.length === 0 || checked.includes("ALL")) {
            return ["ALL"];
        }
        return checked;
    }

    function openUploadModal() {
        const progressBox = document.getElementById("upload-progress-box");
        const terminal = document.getElementById("ingestion-terminal");
        if (progressBox) progressBox.classList.add("hidden");
        if (terminal) terminal.innerHTML = "";

        const modal = document.getElementById("upload-doc-modal");
        if (modal) {
            modal.classList.remove("hidden");
            modal.classList.add("flex");
        }

        const codeInput = document.getElementById("doc-code");
        if (codeInput) codeInput.focus();
    }

    function closeUploadModal() {
        if (isUploading) {
            TVU.ui.showToast("Đang xử lý tệp PDF, vui lòng đợi hoàn tất.", "info");
            return;
        }
        const modal = document.getElementById("upload-doc-modal");
        if (modal) {
            modal.classList.add("hidden");
            modal.classList.remove("flex");
        }
    }

    function appendTerminalLog(message, colorClass = "text-slate-600") {
        const progressBox = document.getElementById("upload-progress-box");
        if (progressBox) progressBox.classList.remove("hidden");

        const terminal = document.getElementById("ingestion-terminal");
        if (!terminal) return;

        const timeStr = new Date().toLocaleTimeString("vi-VN", { hour12: false });
        const p = document.createElement("p");
        p.className = `${colorClass} tabular-nums`;
        p.textContent = `${timeStr}: ${message}`;
        terminal.appendChild(p);
        terminal.scrollTop = terminal.scrollHeight;
    }

    function formatVietnameseDate(dateStr) {
        if (!dateStr) return "";
        const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (!match) return String(dateStr);
        return `${match[3]}/${match[2]}/${match[1]}`;
    }

    function formatKhoaDisplay(appliesToKhoa) {
        const list = Array.isArray(appliesToKhoa)
            ? appliesToKhoa.map((item) => String(item).trim()).filter(Boolean)
            : [String(appliesToKhoa || "").trim()].filter(Boolean);
        if (list.length === 0 || (list.length === 1 && list[0].toUpperCase() === "ALL")) {
            return "Tất cả";
        }
        return list.join(", ");
    }

    function renderDocumentsTable(docs) {
        const tbody = document.getElementById("documents-tbody");
        if (!tbody) return;

        if (!docs || docs.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-sm text-slate-400">Không tìm thấy văn bản quy chế phù hợp.</td></tr>`;
            return;
        }

        tbody.innerHTML = docs.map((doc) => {
            const isPublished = doc.status === "PUBLISHED";
            const statusLabel = isPublished
                ? "Đang hiệu lực"
                : doc.status === "DEPRECATED"
                    ? "Hết hiệu lực"
                    : doc.status;

            const nextStatus = isPublished ? "DEPRECATED" : "PUBLISHED";
            const toggleTitle = isPublished ? "Chuyển sang Hết hiệu lực" : "Kích hoạt lại hiệu lực";
            const statusSwitchHtml = `
                <button type="button" role="switch" aria-checked="${isPublished ? "true" : "false"}"
                    data-action="toggle-status"
                    data-version-id="${escapeHtml(doc.version_id)}"
                    data-decision="${escapeHtml(doc.decision_number)}"
                    data-next-status="${nextStatus}"
                    title="${toggleTitle}"
                    class="inline-flex items-center gap-2.5 group text-left cursor-pointer">
                    <span class="w-8 h-[18px] rounded-full p-0.5 flex items-center transition-colors ${isPublished ? "bg-emerald-600" : "bg-slate-300"}">
                        <span class="w-3.5 h-3.5 rounded-full bg-white shadow-sm transition-transform ${isPublished ? "translate-x-3.5" : "translate-x-0"}"></span>
                    </span>
                    <span class="text-sm ${isPublished ? "text-slate-700" : "text-slate-500"} group-hover:text-slate-900 transition-colors">
                        ${escapeHtml(statusLabel)}
                    </span>
                </button>
            `;

            const khoaText = formatKhoaDisplay(doc.applies_to_khoa);
            const formattedDate = formatVietnameseDate(doc.effective_date);

            return `
                <tr class="hover:bg-slate-50/80 transition-colors">
                    <td class="py-3.5 pl-4 pr-3 font-semibold text-slate-900 whitespace-nowrap align-middle">${escapeHtml(doc.decision_number)}</td>
                    <td class="py-3.5 px-3 text-slate-800 align-middle leading-snug">${escapeHtml(doc.title)}</td>
                    <td class="py-3.5 px-3 text-slate-600 whitespace-nowrap align-middle tabular-nums">${escapeHtml(formattedDate)}</td>
                    <td class="py-3.5 px-3 text-slate-700 whitespace-nowrap align-middle">${escapeHtml(khoaText)}</td>
                    <td class="py-3.5 px-3 text-center text-slate-700 whitespace-nowrap align-middle tabular-nums">${doc.chunk_count}</td>
                    <td class="py-3.5 px-3 whitespace-nowrap align-middle">${statusSwitchHtml}</td>
                    <td class="py-3.5 pl-3 pr-4 text-right whitespace-nowrap align-middle">
                        <div class="inline-flex items-center justify-end gap-1">
                            <button type="button" data-action="inspect-chunks"
                                data-version-id="${escapeHtml(doc.version_id)}"
                                data-decision="${escapeHtml(doc.decision_number)}"
                                title="Xem đoạn trích" aria-label="Xem đoạn trích"
                                class="p-1.5 rounded-md text-slate-500 hover:text-tvuBlue hover:bg-blue-50 transition-colors">
                                <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8">
                                    <path stroke-linecap="round" stroke-linejoin="round" d="M2.25 12s3.75-6.75 9.75-6.75S21.75 12 21.75 12s-3.75 6.75-9.75 6.75S2.25 12 2.25 12z"/>
                                    <circle cx="12" cy="12" r="2.75"/>
                                </svg>
                            </button>
                            <button type="button" data-action="delete-doc"
                                data-version-id="${escapeHtml(doc.version_id)}"
                                data-decision="${escapeHtml(doc.decision_number)}"
                                title="Xóa văn bản" aria-label="Xóa văn bản"
                                class="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors">
                                <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8">
                                    <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
                                </svg>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join("");
    }

    function filterAdminDocuments() {
        const allDocs = TVU.adminState.adminDocumentsList || [];
        const input = document.getElementById("documents-search-input");
        const countLabel = document.getElementById("documents-count-label");
        const keyword = (input ? input.value : "").trim().toLowerCase();

        if (!keyword) {
            if (countLabel) countLabel.textContent = String(allDocs.length);
            renderDocumentsTable(allDocs);
            return;
        }

        const filtered = allDocs.filter((doc) => {
            const khoaStr = Array.isArray(doc.applies_to_khoa)
                ? doc.applies_to_khoa.join(" ")
                : String(doc.applies_to_khoa || "");
            const khoaDisplay = formatKhoaDisplay(doc.applies_to_khoa);
            return (
                (doc.decision_number && doc.decision_number.toLowerCase().includes(keyword)) ||
                (doc.title && doc.title.toLowerCase().includes(keyword)) ||
                (doc.code && doc.code.toLowerCase().includes(keyword)) ||
                khoaStr.toLowerCase().includes(keyword) ||
                khoaDisplay.toLowerCase().includes(keyword)
            );
        });

        if (countLabel) countLabel.textContent = `${filtered.length}/${allDocs.length}`;
        renderDocumentsTable(filtered);
    }

    async function loadAdminDocuments() {
        const state = TVU.adminState;
        const tbody = document.getElementById("documents-tbody");
        if (!tbody) return;

        try {
            const res = await adminAuthFetch(`${API_BASE_URL}/admin/documents`);
            const docs = await res.json();

            if (!res.ok) {
                tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-sm text-red-600">${escapeHtml(docs.detail || "Không có quyền truy cập.")}</td></tr>`;
                return;
            }

            state.adminDocumentsList = Array.isArray(docs) ? docs : [];
            if (TVU.adminChunks && TVU.adminChunks.populateChunksDocSelect) {
                TVU.adminChunks.populateChunksDocSelect(state.adminDocumentsList);
            }

            if (state.adminDocumentsList.length === 0) {
                const countLabel = document.getElementById("documents-count-label");
                if (countLabel) countLabel.textContent = "0";
                tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-sm text-slate-400">Chưa có văn bản quy chế nào trong cơ sở dữ liệu.</td></tr>`;
                return;
            }

            filterAdminDocuments();
        } catch (error) {
            if (error.message !== "Unauthorized" && error.message !== "Forbidden") {
                console.error(error);
                tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-sm text-red-600">Lỗi kết nối API danh sách văn bản.</td></tr>`;
            }
        }
    }

    async function toggleAdminDocumentStatus(versionId, decisionNumber, nextStatus) {
        const isDeprecating = nextStatus === "DEPRECATED";
        const confirmed = await TVU.ui.showConfirm({
            title: isDeprecating ? "Ngừng hiệu lực văn bản?" : "Kích hoạt lại văn bản?",
            message: isDeprecating
                ? `Văn bản "${decisionNumber}" sẽ được đánh dấu Hết hiệu lực và không còn được dùng để trích dẫn cho câu hỏi mới.`
                : `Văn bản "${decisionNumber}" sẽ được khôi phục trạng thái Đang hiệu lực và tham gia tìm kiếm trở lại.`,
            confirmText: isDeprecating ? "Ngừng hiệu lực" : "Kích hoạt lại",
            cancelText: "Hủy",
            type: isDeprecating ? "warning" : "info"
        });
        if (!confirmed) return;

        // Cập nhật lạc quan: trượt công tắc ngay lập tức trong bộ nhớ tạm
        const docsList = TVU.adminState.adminDocumentsList || [];
        const targetDoc = docsList.find((d) => String(d.version_id) === String(versionId));
        const prevStatus = targetDoc ? targetDoc.status : null;
        if (targetDoc) {
            targetDoc.status = nextStatus;
            filterAdminDocuments();
        }

        try {
            const res = await adminAuthFetch(`${API_BASE_URL}/admin/documents/${versionId}/status`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ status: nextStatus })
            });
            const data = await res.json();

            if (!res.ok) {
                if (targetDoc && prevStatus !== null) {
                    targetDoc.status = prevStatus;
                    filterAdminDocuments();
                }
                TVU.ui.showToast(data.detail || "Không thể cập nhật trạng thái văn bản.", "error");
                return;
            }

            TVU.adminState.analyticsDirty = true;
            TVU.ui.showToast(data.message || "Đã cập nhật trạng thái văn bản.", "success");
        } catch (error) {
            if (targetDoc && prevStatus !== null) {
                targetDoc.status = prevStatus;
                filterAdminDocuments();
            }
            if (error.message !== "Unauthorized" && error.message !== "Forbidden") {
                console.error(error);
                TVU.ui.showToast("Lỗi kết nối khi cập nhật trạng thái văn bản.", "error");
            }
        }
    }

    async function deleteAdminDocument(versionId, decisionNumber) {
        const confirmed = await TVU.ui.showConfirm({
            title: "Xóa văn bản quy chế?",
            message: `Bạn có chắc muốn xóa văn bản "${decisionNumber}"? Toàn bộ đoạn văn bản, vector FAISS và tệp PDF liên quan sẽ bị xóa vĩnh viễn.`,
            confirmText: "Xóa vĩnh viễn",
            cancelText: "Hủy",
            type: "danger"
        });
        if (!confirmed) return;

        // Cập nhật lạc quan: gỡ văn bản khỏi bảng ngay lập tức, hoàn tác nếu API lỗi
        const prevDocs = [...(TVU.adminState.adminDocumentsList || [])];
        const nextDocs = prevDocs.filter((d) => String(d.version_id) !== String(versionId));
        TVU.adminState.adminDocumentsList = nextDocs;
        filterAdminDocuments();
        if (TVU.adminChunks && TVU.adminChunks.populateChunksDocSelect) {
            TVU.adminChunks.populateChunksDocSelect(nextDocs);
        }

        try {
            const res = await adminAuthFetch(`${API_BASE_URL}/admin/documents/${versionId}`, {
                method: "DELETE"
            });
            const data = await res.json();

            if (!res.ok) {
                TVU.adminState.adminDocumentsList = prevDocs;
                filterAdminDocuments();
                if (TVU.adminChunks && TVU.adminChunks.populateChunksDocSelect) {
                    TVU.adminChunks.populateChunksDocSelect(prevDocs);
                }
                TVU.ui.showToast(data.detail || "Không thể xóa văn bản.", "error");
                return;
            }

            TVU.ui.showToast(data.message || `Đã xóa văn bản ${decisionNumber}.`, "success");
            TVU.adminState.analyticsDirty = true;

            if (String(TVU.adminState.selectedChunkVersionId) === String(versionId)) {
                TVU.adminState.selectedChunkVersionId = null;
                TVU.adminState.currentChunksData = [];
                const chunksTitle = document.getElementById("chunks-inspector-title");
                const chunksGrid = document.getElementById("chunks-grid");
                if (chunksTitle) chunksTitle.textContent = "Đoạn văn bản đã trích xuất";
                if (chunksGrid) {
                    chunksGrid.innerHTML = `<div class="col-span-full py-8 text-center text-xs text-slate-400">Văn bản đang xem đã bị xóa. Vui lòng chọn văn bản khác.</div>`;
                }
            }
        } catch (error) {
            TVU.adminState.adminDocumentsList = prevDocs;
            filterAdminDocuments();
            if (TVU.adminChunks && TVU.adminChunks.populateChunksDocSelect) {
                TVU.adminChunks.populateChunksDocSelect(prevDocs);
            }
            if (error.message !== "Unauthorized" && error.message !== "Forbidden") {
                console.error(error);
                TVU.ui.showToast("Lỗi kết nối khi xóa văn bản.", "error");
            }
        }
    }

    async function handleUploadFormSubmit(e) {
        e.preventDefault();
        if (isUploading) return;

        const fileInput = document.getElementById("doc-file");
        const file = fileInput && fileInput.files ? fileInput.files[0] : null;
        if (!file) {
            TVU.ui.showToast("Vui lòng chọn một tệp PDF quy chế.", "error");
            return;
        }

        const codeEl = document.getElementById("doc-code");
        const code = codeEl ? codeEl.value.trim().toUpperCase() : "DOC_" + Date.now();

        const decisionEl = document.getElementById("doc-decision");
        const decision = decisionEl ? decisionEl.value.trim() : "";

        const titleEl = document.getElementById("doc-title");
        const title = titleEl ? titleEl.value.trim() : "";

        const categoryEl = document.getElementById("doc-category");
        const category = categoryEl ? categoryEl.value : "HOC_VU";

        const effectiveDateEl = document.getElementById("doc-effective-date");
        const effectiveDate = effectiveDateEl ? effectiveDateEl.value : new Date().toISOString().split("T")[0];

        const khoaArray = getSelectedKhoaArray();

        const formData = new FormData();
        formData.append("code", code);
        formData.append("title", title);
        formData.append("category", category);
        formData.append("decision_number", decision);
        formData.append("effective_date", effectiveDate);
        formData.append("applies_to_khoa", JSON.stringify(khoaArray));
        formData.append("file", file);

        const terminal = document.getElementById("ingestion-terminal");
        if (terminal) terminal.innerHTML = "";

        const btnSubmit = document.getElementById("btn-upload-submit");
        const originalBtnHtml = btnSubmit ? btnSubmit.innerHTML : "";
        if (btnSubmit) {
            btnSubmit.disabled = true;
            btnSubmit.classList.add("opacity-70", "cursor-not-allowed");
            btnSubmit.innerHTML = `<span>Đang trích xuất và lập chỉ mục...</span>`;
        }

        const statusBadge = document.getElementById("faiss-status-badge");
        if (statusBadge) {
            statusBadge.textContent = "Đang xử lý...";
            statusBadge.className = "font-medium text-tvuBlue";
        }

        isUploading = true;
        appendTerminalLog(
            `Đang gửi tệp "${file.name}", dung lượng ${(file.size / 1024 / 1024).toFixed(2)} MB.`,
            "text-slate-700"
        );
        appendTerminalLog(
            "Đang trích xuất văn bản PDF và tạo vector tìm kiếm, vui lòng đợi.",
            "text-tvuBlue"
        );

        let uploadSucceeded = false;

        try {
            const response = await adminAuthFetch(`${API_BASE_URL}/admin/upload-document`, {
                method: "POST",
                body: formData
            });

            const data = await response.json();

            if (!response.ok) {
                const errMsg = data.detail || "Không thể nạp tài liệu quy chế.";
                appendTerminalLog(`Lỗi: ${errMsg}`, "text-red-600");
                TVU.ui.showToast(errMsg, "error");
                if (statusBadge) {
                    statusBadge.textContent = "Xử lý thất bại";
                    statusBadge.className = "font-medium text-red-600";
                }
                return;
            }

            appendTerminalLog(
                `${data.message} Đã lưu ${data.total_chunks} đoạn văn bản cho khóa ${khoaArray.join(", ")}.`,
                "text-emerald-700 font-medium"
            );

            if (statusBadge) {
                statusBadge.textContent = "Hoàn tất";
                statusBadge.className = "font-medium text-emerald-700";
            }

            TVU.ui.showToast(`Nạp thành công ${data.total_chunks} đoạn vào chỉ mục FAISS.`, "success");
            const form = document.getElementById("upload-doc-form");
            if (form) form.reset();

            await loadAdminDocuments();
            TVU.adminState.analyticsDirty = true;

            uploadSucceeded = true;
        } catch (error) {
            if (error.message !== "Unauthorized" && error.message !== "Forbidden") {
                console.error("Upload Error:", error);
                appendTerminalLog("Lỗi kết nối tới máy chủ Backend.", "text-red-600");
                TVU.ui.showToast("Lỗi kết nối khi tải tài liệu lên máy chủ.", "error");
            }
        } finally {
            isUploading = false;
            if (btnSubmit) {
                btnSubmit.disabled = false;
                btnSubmit.classList.remove("opacity-70", "cursor-not-allowed");
                btnSubmit.innerHTML = originalBtnHtml;
            }
        }

        if (uploadSucceeded) {
            setTimeout(() => {
                if (!isUploading) {
                    closeUploadModal();
                }
            }, 900);
        }
    }

    function initDocumentsEvents() {
        const openModalBtn = document.getElementById("btn-open-upload-modal");
        if (openModalBtn) {
            openModalBtn.addEventListener("click", openUploadModal);
        }

        document.querySelectorAll('[data-action="close-upload-modal"]').forEach((btn) => {
            btn.addEventListener("click", closeUploadModal);
        });

        const modal = document.getElementById("upload-doc-modal");
        if (modal) {
            modal.addEventListener("click", (e) => {
                if (e.target === modal) closeUploadModal();
            });
        }

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) {
                closeUploadModal();
            }
        });

        const searchInput = document.getElementById("documents-search-input");
        if (searchInput) {
            searchInput.addEventListener("input", filterAdminDocuments);
        }

        const uploadForm = document.getElementById("upload-doc-form");
        if (uploadForm) {
            uploadForm.addEventListener("submit", handleUploadFormSubmit);
        }

        const khoaGroup = document.getElementById("doc-khoa-group");
        if (khoaGroup) {
            khoaGroup.addEventListener("change", (e) => {
                const checkbox = e.target.closest('input[name="doc-khoa"]');
                if (checkbox) {
                    handleDocKhoaChange(checkbox);
                }
            });
        }

        const tbody = document.getElementById("documents-tbody");
        if (tbody) {
            tbody.addEventListener("click", (e) => {
                const inspectBtn = e.target.closest('[data-action="inspect-chunks"]');
                if (inspectBtn && TVU.adminChunks) {
                    TVU.adminChunks.inspectDocumentChunks(
                        inspectBtn.dataset.versionId,
                        inspectBtn.dataset.decision,
                        true
                    );
                    return;
                }

                const toggleBtn = e.target.closest('[data-action="toggle-status"]');
                if (toggleBtn) {
                    toggleAdminDocumentStatus(
                        toggleBtn.dataset.versionId,
                        toggleBtn.dataset.decision,
                        toggleBtn.dataset.nextStatus
                    );
                    return;
                }

                const deleteBtn = e.target.closest('[data-action="delete-doc"]');
                if (deleteBtn) {
                    deleteAdminDocument(deleteBtn.dataset.versionId, deleteBtn.dataset.decision);
                }
            });
        }
    }

    TVU.adminDocuments = {
        handleDocKhoaChange,
        openUploadModal,
        closeUploadModal,
        appendTerminalLog,
        filterAdminDocuments,
        loadAdminDocuments,
        toggleAdminDocumentStatus,
        deleteAdminDocument,
        initDocumentsEvents
    };
})(window.TVU = window.TVU || {});
