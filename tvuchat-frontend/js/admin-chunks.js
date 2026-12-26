// Phân hệ kiểm tra các đoạn văn bản đã tách (Chunks) và đối chiếu mã chỉ mục FAISS
(function (TVU) {
    const { API_BASE_URL } = TVU.config;
    const { escapeHtml, adminAuthFetch } = TVU.utils;

    function populateChunksDocSelect(docs) {
        const select = document.getElementById("chunks-doc-select");
        if (!select) return;

        if (!docs || docs.length === 0) {
            select.innerHTML = `<option value="">Chưa có văn bản quy chế nào</option>`;
            return;
        }

        select.innerHTML = docs.map((doc) =>
            `<option value="${escapeHtml(doc.version_id)}">${escapeHtml(doc.decision_number)}, ${escapeHtml(doc.title)}, ${doc.chunk_count} đoạn</option>`
        ).join("");

        if (TVU.adminState.selectedChunkVersionId) {
            select.value = String(TVU.adminState.selectedChunkVersionId);
        }
    }

    function renderChunksGrid(chunks) {
        const grid = document.getElementById("chunks-grid");
        if (!grid) return;

        if (!chunks || chunks.length === 0) {
            grid.innerHTML = `<div class="col-span-full py-8 text-center text-xs text-slate-400">Không tìm thấy đoạn văn bản nào phù hợp.</div>`;
            return;
        }

        grid.innerHTML = chunks.map((chunk) => `
            <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div class="flex items-center justify-between gap-2 text-xs">
                    <span class="font-bold text-tvuBlue">Đoạn #${String(chunk.chunk_index).padStart(3, "0")} | Trang ${escapeHtml(chunk.page_number)}</span>
                    <span class="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-mono text-[11px] font-semibold">FAISS ID: ${escapeHtml(chunk.faiss_id)}</span>
                </div>
                <p class="text-xs text-slate-700 leading-relaxed whitespace-pre-line">${escapeHtml(chunk.content)}</p>
            </div>
        `).join("");
    }

    function filterDisplayedChunks() {
        const input = document.getElementById("chunks-search-input");
        const keyword = (input ? input.value : "").trim().toLowerCase();
        const allChunks = TVU.adminState.currentChunksData || [];

        if (!keyword) {
            renderChunksGrid(allChunks);
            return;
        }

        const filtered = allChunks.filter((chunk) =>
            (chunk.content && chunk.content.toLowerCase().includes(keyword)) ||
            String(chunk.page_number).includes(keyword) ||
            String(chunk.faiss_id).includes(keyword)
        );
        renderChunksGrid(filtered);
    }

    let chunksAbortController = null;

    async function inspectDocumentChunks(versionId, decisionNumber, shouldSwitchTab = true) {
        const state = TVU.adminState;
        if (shouldSwitchTab && TVU.admin && TVU.admin.switchAdminTab) {
            TVU.admin.switchAdminTab("chunks");
        }

        if (chunksAbortController) {
            chunksAbortController.abort();
        }
        chunksAbortController = new AbortController();

        state.selectedChunkVersionId = String(versionId);
        const selectEl = document.getElementById("chunks-doc-select");
        if (selectEl) selectEl.value = state.selectedChunkVersionId;

        const searchInput = document.getElementById("chunks-search-input");
        if (searchInput) searchInput.value = "";

        const titleEl = document.getElementById("chunks-inspector-title");
        if (titleEl) titleEl.textContent = `Đoạn văn bản đã trích xuất: ${decisionNumber}`;

        const grid = document.getElementById("chunks-grid");
        if (!grid) return;
        grid.innerHTML = `<div class="col-span-full py-8 text-center text-xs text-slate-400">Đang tải danh sách đoạn văn bản từ cơ sở dữ liệu...</div>`;

        try {
            const res = await adminAuthFetch(
                `${API_BASE_URL}/admin/documents/${encodeURIComponent(versionId)}/chunks?limit=200`,
                { signal: chunksAbortController.signal }
            );
            const data = await res.json();

            if (!res.ok || !data.chunks || data.chunks.length === 0) {
                state.currentChunksData = [];
                grid.innerHTML = `<div class="col-span-full py-8 text-center text-xs text-slate-400">Không tìm thấy dữ liệu đoạn trích nào cho văn bản này.</div>`;
                return;
            }

            state.currentChunksData = data.chunks;
            renderChunksGrid(state.currentChunksData);
        } catch (error) {
            if (error.name === "AbortError") return;
            if (error.message !== "Unauthorized" && error.message !== "Forbidden") {
                console.error(error);
                state.currentChunksData = [];
                grid.innerHTML = `<div class="col-span-full py-8 text-center text-xs text-red-500">Lỗi khi tải dữ liệu đoạn văn bản.</div>`;
            }
        }
    }

    function onChunksDocSelectChange(versionId) {
        if (!versionId) return;
        const docs = TVU.adminState.adminDocumentsList || [];
        const matched = docs.find((d) => String(d.version_id) === String(versionId));
        const decisionNumber = matched ? matched.decision_number : `Phiên bản #${versionId}`;
        inspectDocumentChunks(versionId, decisionNumber, false);
    }

    function initChunksEvents() {
        const selectEl = document.getElementById("chunks-doc-select");
        if (selectEl) {
            selectEl.addEventListener("change", () => onChunksDocSelectChange(selectEl.value));
        }

        const searchInput = document.getElementById("chunks-search-input");
        if (searchInput) {
            searchInput.addEventListener("input", () => filterDisplayedChunks());
        }
    }

    TVU.adminChunks = {
        populateChunksDocSelect,
        renderChunksGrid,
        filterDisplayedChunks,
        inspectDocumentChunks,
        initChunksEvents
    };
})(window.TVU = window.TVU || {});

