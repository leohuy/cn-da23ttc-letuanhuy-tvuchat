// Xử lý gom nhóm thẻ trích dẫn quy chế và điều khiển Modal mở tệp PDF theo trang
(function (TVU) {
    const { API_BASE_URL } = TVU.config;
    const { escapeHtml } = TVU.utils;

    function renderCitationBadges(containerEl, citations) {
        if (!containerEl || !citations || !Array.isArray(citations) || citations.length === 0) return;

        containerEl.classList.remove("hidden");
        containerEl.innerHTML = "";

        const groupedMap = new Map();
        citations.forEach((cit) => {
            const decisionKey = (cit.decision_number || "Quy chế TVU").trim();
            if (!groupedMap.has(decisionKey)) {
                groupedMap.set(decisionKey, {
                    version_id: cit.version_id || null,
                    decision_number: decisionKey,
                    doc_title: cit.doc_title || "Quy chế đào tạo trình độ đại học",
                    pages: []
                });
            } else if (!groupedMap.get(decisionKey).version_id && cit.version_id) {
                groupedMap.get(decisionKey).version_id = cit.version_id;
            }
            const pageNum = Number(cit.page_number);
            if (!Number.isNaN(pageNum) && !groupedMap.get(decisionKey).pages.includes(pageNum)) {
                groupedMap.get(decisionKey).pages.push(pageNum);
            }
        });

        groupedMap.forEach((group) => {
            group.pages.sort((a, b) => a - b);
            const pagesText = group.pages.length > 0 ? `Trang ${group.pages.join(", ")}` : "Tài liệu tham khảo";
            group.pagesText = pagesText;

            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-200 text-slate-700 hover:text-tvuBlue text-xs font-medium transition-colors";
            btn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5 text-tvuBlue shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <span>${escapeHtml(group.decision_number)}, <strong>${escapeHtml(pagesText.toLowerCase())}</strong></span>
            `;
            btn.addEventListener("click", () => openCitationModal(group));
            containerEl.appendChild(btn);
        });
    }

    function openCitationModal(citation) {
        document.getElementById("modal-decision-number").textContent = citation.decision_number || "Văn bản Quy chế TVU";
        document.getElementById("modal-doc-title").textContent = citation.doc_title || "Quy chế đào tạo trình độ đại học";
        document.getElementById("modal-page-number").textContent = citation.pagesText || `Trang ${citation.page_number}`;

        const linksContainer = document.getElementById("modal-page-links");
        if (linksContainer) {
            linksContainer.innerHTML = "";
            const basePdfUrl = citation.version_id
                ? `${API_BASE_URL}/chat/documents/${encodeURIComponent(citation.version_id)}/view`
                : `${API_BASE_URL}/chat/documents/by-decision/view?decision_number=${encodeURIComponent(citation.decision_number || "")}`;

            const pages = Array.isArray(citation.pages) && citation.pages.length > 0
                ? citation.pages
                : (citation.page_number ? [citation.page_number] : []);

            if (pages.length > 0) {
                pages.forEach((pageNum) => {
                    const link = document.createElement("a");
                    link.href = `${basePdfUrl}#page=${pageNum}`;
                    link.target = "_blank";
                    link.rel = "noopener noreferrer";
                    link.className = "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-tvuBlue hover:bg-tvuBlueDark text-white text-xs font-medium transition-colors";
                    link.innerHTML = `<span>Mở trang ${escapeHtml(String(pageNum))}</span>`;
                    linksContainer.appendChild(link);
                });
            } else {
                const link = document.createElement("a");
                link.href = basePdfUrl;
                link.target = "_blank";
                link.rel = "noopener noreferrer";
                link.className = "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-tvuBlue hover:bg-tvuBlueDark text-white text-xs font-medium transition-colors";
                link.innerHTML = `<span>Mở tệp PDF gốc</span>`;
                linksContainer.appendChild(link);
            }
        }

        const modal = document.getElementById("citation-modal");
        if (modal) {
            modal.classList.remove("hidden");
            modal.classList.add("flex");
        }
    }

    function closeCitationModal() {
        const modal = document.getElementById("citation-modal");
        if (modal) {
            modal.classList.add("hidden");
            modal.classList.remove("flex");
        }
    }

    function initCitationModalEvents() {
        document.querySelectorAll('[data-action="close-citation-modal"]').forEach((btn) => {
            btn.addEventListener("click", closeCitationModal);
        });

        const modal = document.getElementById("citation-modal");
        if (modal) {
            modal.addEventListener("click", (e) => {
                if (e.target === modal) closeCitationModal();
            });
        }

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) {
                closeCitationModal();
            }
        });
    }

    TVU.chatCitations = {
        renderCitationBadges,
        openCitationModal,
        closeCitationModal,
        initCitationModalEvents
    };
})(window.TVU = window.TVU || {});

