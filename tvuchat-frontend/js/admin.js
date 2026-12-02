let topicAnalyticsList = [];
let selectedTopicId = null;
let topicBarChartInstance = null;

// =========================================================================
// 1. KHỞI TẠO & KIỂM TRA ĐĂNG NHẬP
// =========================================================================
document.addEventListener("DOMContentLoaded", () => {
    const token = getAccessToken();
    const userInfo = getUserInfo();

    if (!token || !userInfo) {
        window.location.href = "../index.html";
        return;
    }

    const adminFullNameEl = document.getElementById("admin-fullname");
    if (adminFullNameEl && userInfo.full_name) {
        adminFullNameEl.textContent = userInfo.full_name;
    }

    // Tải đồng thời dữ liệu thống kê thật & danh sách văn bản từ Supabase
    loadTopicAnalytics();
    loadAdminDocuments();
    refreshLucideIcons();
});

function refreshLucideIcons() {
    if (window.lucide && typeof window.lucide.createIcons === "function") {
        window.lucide.createIcons();
    }
}

function handleAdminLogout() {
    clearAuthSession();
    window.location.href = "../index.html";
}

function refreshAnalyticsView() {
    loadTopicAnalytics();
}

async function adminAuthFetch(url, options = {}) {
    const token = getAccessToken();
    const headers = {
        ...options.headers,
        "Authorization": `Bearer ${token}`
    };

    const response = await fetch(url, { ...options, headers });

    if (response.status === 401) {
        showToast("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", "error");
        clearAuthSession();
        setTimeout(() => { window.location.href = "../index.html"; }, 1000);
        throw new Error("Unauthorized");
    }

    return response;
}

// =========================================================================
// 2. TẢI DỮ LIỆU THỐNG KÊ CHỦ ĐỀ THẬT TỪ SUPABASE
// =========================================================================
async function loadTopicAnalytics() {
    const cohortEl = document.getElementById("filter-cohort");
    const periodEl = document.getElementById("filter-period");
    const cohort = cohortEl ? cohortEl.value : "ALL";
    const period = periodEl ? periodEl.value : "30d";

    try {
        const res = await adminAuthFetch(
            `${API_BASE_URL}/admin/analytics/topics?cohort=${encodeURIComponent(cohort)}&period=${encodeURIComponent(period)}`
        );
        const data = await res.json();

        if (!res.ok) {
            showToast(data.detail || "Không thể tải dữ liệu thống kê.", "error");
            return;
        }

        // 1. Cập nhật 4 thẻ KPI Chiến lược & Vận hành RAG
        const kpis = data.kpis;
        if (kpis) {
            // Thẻ 1: Tổng câu hỏi
            const totalEl = document.getElementById("kpi-total-queries");
            if (totalEl) totalEl.textContent = kpis.total_queries;

            const activeStudentsEl = document.getElementById("kpi-active-students");
            if (activeStudentsEl) activeStudentsEl.textContent = kpis.active_students || 0;

            // Thẻ 2: Kho Văn bản Quy chế
            const totalDocsEl = document.getElementById("kpi-total-docs");
            if (totalDocsEl) totalDocsEl.textContent = kpis.total_docs || 0;

            const totalChunksEl = document.getElementById("kpi-total-chunks");
            if (totalChunksEl) totalChunksEl.textContent = `${kpis.total_chunks || 0} chunks`;

            // Thẻ 3: Tốc độ phản hồi AI
            const aiSpeedEl = document.getElementById("kpi-ai-speed");
            if (aiSpeedEl) aiSpeedEl.textContent = kpis.ai_response_time || "~1.2s";

            // Thẻ 4: Lỗ hổng Tri thức cần nạp
            const gapsCountEl = document.getElementById("kpi-knowledge-gaps");
            if (gapsCountEl) gapsCountEl.textContent = kpis.knowledge_gaps_count !== undefined ? kpis.knowledge_gaps_count : (data.knowledge_gaps ? data.knowledge_gaps.length : 0);
        }

        // 2. Cập nhật dữ liệu chủ đề, cảnh báo lỗ hổng tri thức & biểu đồ
        topicAnalyticsList = data.topics || [];
        if (topicAnalyticsList.length > 0 && !topicAnalyticsList.some(t => t.id === selectedTopicId)) {
            selectedTopicId = topicAnalyticsList[0].id;
        }

        renderCharts(topicAnalyticsList);
        renderKnowledgeGaps(data.knowledge_gaps);
        renderTopicSelectorList();
        if (selectedTopicId) {
            renderTrendingQuestionsTable(selectedTopicId);
        }

    } catch (error) {
        if (error.message !== "Unauthorized") {
            console.error("Analytics Load Error:", error);
            showToast("Lỗi kết nối API thống kê chủ đề.", "error");
        }
    }
}

function renderKnowledgeGaps(gaps) {
    const container = document.getElementById("knowledge-gaps-list");
    const badgeEl = document.getElementById("knowledge-gaps-badge");
    if (!container) return;

    if (!gaps || gaps.length === 0) {
        if (badgeEl) {
            badgeEl.innerHTML = `<span class="inline-flex items-center gap-1"><i data-lucide="check" class="w-3 h-3"></i> Đã đủ quy chế</span>`;
            badgeEl.className = "px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold";
        }
        container.innerHTML = `
            <div class="p-6 text-center rounded-xl bg-emerald-50/60 border border-emerald-100 space-y-2">
                <div class="w-10 h-10 mx-auto rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
                    <i data-lucide="check-circle-2" class="w-5 h-5"></i>
                </div>
                <p class="text-xs font-bold text-emerald-800">Kho Tri thức Đáp ứng Rất Tốt!</p>
                <p class="text-[11px] text-slate-500 leading-relaxed">Toàn bộ câu hỏi gần đây đều được đối chiếu và trích dẫn chuẩn xác từ các văn bản quy chế hiện có.</p>
            </div>
        `;
        refreshLucideIcons();
        return;
    }

    if (badgeEl) {
        badgeEl.textContent = `${gaps.length} câu cần bổ sung`;
        badgeEl.className = "px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200/80 text-[10px] font-bold";
    }

    container.innerHTML = gaps.map(gap => `
        <div class="p-3 rounded-xl bg-amber-50/40 border border-amber-200/70 hover:border-amber-300 transition-all space-y-1.5">
            <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-700 font-bold text-[10px]">${escapeHtml(gap.cohort)}</span>
                    ${gap.count > 1 ? `<span class="px-1.5 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-bold">Hỏi ${gap.count} lần</span>` : ""}
                    <span class="text-[10px] text-slate-400 font-medium">${gap.created_at || "Gần đây"}</span>
                </div>
            </div>
            <p class="text-xs text-slate-800 font-medium leading-snug line-clamp-2">"${escapeHtml(gap.question)}"</p>
            <div class="flex items-center justify-between pt-1 border-t border-amber-100 text-[11px]">
                <span class="text-[10px] text-slate-500">Chủ đề: <strong style="color: ${gap.topic_color}">${escapeHtml(gap.topic_name)}</strong></span>
            </div>
        </div>
    `).join("");
    refreshLucideIcons();
}

function renderCharts(topics) {
    if (!topics) topics = [];

    const barCtx = document.getElementById("topicBarChart").getContext("2d");
    if (topicBarChartInstance) topicBarChartInstance.destroy();

    topicBarChartInstance = new Chart(barCtx, {
        type: "bar",
        data: {
            labels: topics.map(t => t.shortName),
            datasets: [{
                label: "Số lượt câu hỏi",
                data: topics.map(t => t.count),
                backgroundColor: topics.map(t => t.color),
                borderRadius: 8,
                barThickness: 24
            }]
        },
        options: {
            indexAxis: "y",
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: (ctx) => ` ${ctx.raw} câu hỏi (${topics[ctx.dataIndex] ? topics[ctx.dataIndex].percent : 0}%)`
                    }
                }
            },
            scales: {
                x: { grid: { color: "#f1f5f9" }, ticks: { stepSize: 1, font: { family: "Inter", size: 11 } } },
                y: { grid: { display: false }, ticks: { font: { family: "Inter", size: 12, weight: "600" }, color: "#1e293b" } }
            },
            onClick: (_, elements) => {
                if (elements.length > 0) {
                    selectTopicDetail(topics[elements[0].index].id);
                }
            }
        }
    });
}

function renderTopicSelectorList() {
    const container = document.getElementById("topic-selector-list");
    if (!container) return;

    if (topicAnalyticsList.length === 0) {
        container.innerHTML = `<div class="p-4 text-center text-xs text-slate-400">Chưa có dữ liệu chủ đề.</div>`;
        return;
    }

    container.innerHTML = topicAnalyticsList.map((topic, index) => {
        const isSelected = topic.id === selectedTopicId;
        const cardStyle = isSelected
            ? "border-tvuBlue bg-blue-50/60 ring-1 ring-tvuBlue/30"
            : "border-slate-200 hover:border-slate-300 bg-white";

        return `
            <button type="button" onclick="selectTopicDetail('${topic.id}')"
                class="w-full text-left p-3.5 rounded-xl border transition-all ${cardStyle}">
                <div class="flex items-center justify-between gap-2 mb-1.5">
                    <span class="text-xs font-bold text-slate-800">${index + 1}. ${escapeHtml(topic.name)}</span>
                    <span class="text-xs font-bold text-tvuBlue shrink-0">${topic.count} câu</span>
                </div>
                <div class="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                    <div class="h-full rounded-full transition-all duration-500"
                        style="width: ${topic.percent}%; background-color: ${topic.color};"></div>
                </div>
                <div class="flex justify-between text-[11px] text-slate-500 mt-1">
                    <span>Tỉ lệ: ${topic.percent}%</span>
                    <span class="text-tvuBlue font-medium flex items-center gap-0.5">${isSelected ? 'Đang xem <i data-lucide="chevron-right" class="w-3 h-3 inline"></i>' : 'Xem câu hỏi'}</span>
                </div>
            </button>
        `;
    }).join("");
    refreshLucideIcons();
}

function selectTopicDetail(topicId) {
    selectedTopicId = topicId;
    renderTopicSelectorList();
    renderTrendingQuestionsTable(topicId);
}

function renderTrendingQuestionsTable(topicId) {
    const topic = topicAnalyticsList.find(t => t.id === topicId) || topicAnalyticsList[0];
    if (!topic) return;

    const index = topicAnalyticsList.findIndex(t => t.id === topic.id) + 1;
    const headingEl = document.getElementById("selected-topic-heading");
    const badgeEl = document.getElementById("selected-topic-badge");

    if (headingEl) headingEl.textContent = `${index}. ${topic.name}`;
    if (badgeEl) badgeEl.textContent = `${topic.count} lượt hỏi (${topic.percent}%)`;

    const tbody = document.getElementById("trending-questions-tbody");
    if (!tbody) return;

    if (!topic.questions || topic.questions.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" class="py-6 text-center text-xs text-slate-400">Chưa có câu hỏi nào thuộc chủ đề này trong bộ lọc hiện tại.</td></tr>`;
        return;
    }

    tbody.innerHTML = topic.questions.map(q => {
        const badgeStyle = q.action.includes("Ghim") || q.action.includes("bổ sung")
            ? "bg-amber-50 text-amber-800 border border-amber-200"
            : "bg-emerald-50 text-emerald-700 border border-emerald-200";

        return `
            <tr class="hover:bg-slate-50/80 transition-colors">
                <td class="py-3 pr-3 font-medium text-slate-800 leading-snug">${escapeHtml(q.text)}</td>
                <td class="py-3 px-2 text-center font-bold text-tvuBlue">${q.count}</td>
                <td class="py-3 px-2 text-center">
                    <span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-semibold">${escapeHtml(q.cohort)}</span>
                </td>
                <td class="py-3 pl-2 text-right">
                    <span class="inline-block px-2.5 py-1 rounded-lg text-[11px] font-semibold ${badgeStyle}">${escapeHtml(q.action)}</span>
                </td>
            </tr>
        `;
    }).join("");
}

// =========================================================================
// 3. XỬ LÝ UPLOAD PDF QUY CHẾ THẬT (/admin/upload-document)
// =========================================================================
document.getElementById("upload-doc-form").addEventListener("submit", async (e) => {
    e.preventDefault();

    const fileInput = document.getElementById("doc-file");
    const file = fileInput.files[0];
    if (!file) {
        showToast("Vui lòng chọn một tệp PDF quy chế.", "error");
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

    const rawKhoaEl = document.getElementById("doc-khoa");
    const rawKhoa = rawKhoaEl ? rawKhoaEl.value : "ALL";

    // Chuyển đổi sang mảng JSON để khớp với json.loads(applies_to_khoa) ở Backend
    const khoaArray = rawKhoa.split(",").map(k => k.trim().toUpperCase()).filter(Boolean);

    const formData = new FormData();
    formData.append("code", code);
    formData.append("title", title);
    formData.append("category", category);
    formData.append("decision_number", decision);
    formData.append("effective_date", effectiveDate);
    formData.append("applies_to_khoa", JSON.stringify(khoaArray));
    formData.append("file", file);

    const btnSubmit = document.getElementById("btn-upload-submit");
    const originalBtnHtml = btnSubmit ? btnSubmit.innerHTML : "";
    if (btnSubmit) {
        btnSubmit.disabled = true;
        btnSubmit.classList.add("opacity-70", "cursor-not-allowed");
        btnSubmit.innerHTML = `<span>⏳ Đang chạy OCR & Nhúng Vector...</span>`;
    }

    const statusBadge = document.getElementById("faiss-status-badge");
    if (statusBadge) {
        statusBadge.textContent = "FAISS Index: Processing...";
        statusBadge.className = "text-amber-400 font-semibold";
    }

    appendTerminalLog(`[UPLOAD] Đang gửi tệp "${file.name}" (${(file.size / 1024 / 1024).toFixed(2)} MB)...`, "text-sky-400");
    appendTerminalLog(`[OCR] Đang trích xuất văn bản PDF & tạo vector embeddings. Vui lòng đợi...`, "text-amber-300");

    try {
        const response = await adminAuthFetch(`${API_BASE_URL}/admin/upload-document`, {
            method: "POST",
            body: formData
        });

        const data = await response.json();

        if (!response.ok) {
            const errMsg = data.detail || "Không thể nạp tài liệu quy chế.";
            appendTerminalLog(`[ERROR] ${errMsg}`, "text-red-400");
            showToast(errMsg, "error");
            if (statusBadge) {
                statusBadge.textContent = "FAISS Index: Error";
                statusBadge.className = "text-red-400";
            }
            return;
        }

        appendTerminalLog(`[SUCCESS] ${data.message} (Tổng số: ${data.total_chunks} chunks)`, "text-emerald-400");
        appendTerminalLog(`[FAISS] Đã đồng bộ chỉ mục vector cho khóa: ${khoaArray.join(", ")}`, "text-emerald-300");

        if (statusBadge) {
            statusBadge.textContent = "FAISS Index: Synced ✓";
            statusBadge.className = "text-emerald-400 font-semibold";
        }

        showToast(`Nạp thành công ${data.total_chunks} chunks vào FAISS!`, "success");
        document.getElementById("upload-doc-form").reset();

        await loadAdminDocuments();

    } catch (error) {
        if (error.message !== "Unauthorized") {
            console.error("Upload Error:", error);
            appendTerminalLog(`[FATAL] Lỗi kết nối tới server Backend (127.0.0.1:8000).`, "text-red-400");
            showToast("Lỗi kết nối khi tải tài liệu lên server.", "error");
        }
    } finally {
        if (btnSubmit) {
            btnSubmit.disabled = false;
            btnSubmit.classList.remove("opacity-70", "cursor-not-allowed");
            btnSubmit.innerHTML = originalBtnHtml;
        }
    }
});

function appendTerminalLog(message, colorClass = "text-slate-300") {
    const terminal = document.getElementById("ingestion-terminal");
    if (!terminal) return;
    const timeStr = new Date().toLocaleTimeString("vi-VN", { hour12: false });
    const p = document.createElement("p");
    p.className = colorClass;
    p.textContent = `[${timeStr}] ${message}`;
    terminal.appendChild(p);
    terminal.scrollTop = terminal.scrollHeight;
}

// =========================================================================
// 4. TẢI DANH SÁCH VĂN BẢN & KIỂM TRA CHUNKS TỪ SUPABASE
// =========================================================================
async function loadAdminDocuments() {
    const tbody = document.getElementById("documents-tbody");
    if (!tbody) return;

    try {
        const res = await adminAuthFetch(`${API_BASE_URL}/admin/documents`);
        const docs = await res.json();

        if (!res.ok) {
            tbody.innerHTML = `<tr><td colspan="6" class="py-6 text-center text-xs text-red-500">${docs.detail || "Không có quyền truy cập."}</td></tr>`;
            return;
        }

        if (docs.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="py-6 text-center text-xs text-slate-400">Chưa có văn bản quy chế nào trong cơ sở dữ liệu.</td></tr>`;
            return;
        }

        tbody.innerHTML = docs.map(doc => {
            const isPublished = doc.status === "PUBLISHED" || doc.status === "ACTIVE";
            const statusBadge = isPublished
                ? `<span class="px-2 py-0.5 rounded-full bg-green-100 text-green-700 text-xs font-bold">${escapeHtml(doc.status)}</span>`
                : `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-xs font-semibold">${escapeHtml(doc.status)}</span>`;

            const khoaText = Array.isArray(doc.applies_to_khoa) ? doc.applies_to_khoa.join(", ") : doc.applies_to_khoa;

            return `
                <tr class="hover:bg-slate-50/80 transition-colors">
                    <td class="py-3 pr-2 font-bold text-tvuBlue whitespace-nowrap">${escapeHtml(doc.decision_number)}</td>
                    <td class="py-3 px-2 text-slate-700">
                        <div class="font-medium">${escapeHtml(doc.title)}</div>
                        <div class="text-[11px] text-slate-400">Mã: ${escapeHtml(doc.code)} • Hiệu lực: ${doc.effective_date}</div>
                    </td>
                    <td class="py-3 px-2">
                        <span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-xs font-semibold">${escapeHtml(khoaText)}</span>
                    </td>
                    <td class="py-3 px-2 text-center font-semibold text-slate-700">${doc.chunk_count}</td>
                    <td class="py-3 px-2">${statusBadge}</td>
                    <td class="py-3 pl-2 text-right whitespace-nowrap">
                        <button onclick="inspectDocumentChunks('${doc.version_id}', '${escapeHtml(doc.decision_number)}')"
                            class="text-xs font-semibold text-tvuBlue hover:underline">
                            Xem Chunks →
                        </button>
                    </td>
                </tr>
            `;
        }).join("");

    } catch (error) {
        if (error.message !== "Unauthorized") {
            console.error(error);
            tbody.innerHTML = `<tr><td colspan="6" class="py-6 text-center text-xs text-red-400">Lỗi kết nối API danh sách văn bản.</td></tr>`;
        }
    }
}

async function inspectDocumentChunks(versionId, decisionNumber) {
    switchAdminTab("chunks");
    const titleEl = document.getElementById("chunks-inspector-title");
    if (titleEl) titleEl.textContent = `Dữ liệu Chunks OCR — ${decisionNumber}`;

    const grid = document.getElementById("chunks-grid");
    if (!grid) return;
    grid.innerHTML = `<div class="col-span-full py-8 text-center text-xs text-slate-400">Đang tải các đoạn văn bản đã tách chunk từ Supabase...</div>`;

    try {
        const res = await adminAuthFetch(`${API_BASE_URL}/admin/documents/${versionId}/chunks?limit=60`);
        const data = await res.json();

        if (!res.ok || !data.chunks || data.chunks.length === 0) {
            grid.innerHTML = `<div class="col-span-full py-8 text-center text-xs text-slate-400">Không tìm thấy dữ liệu chunk nào cho văn bản này.</div>`;
            return;
        }

        grid.innerHTML = data.chunks.map(chunk => `
            <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div class="flex items-center justify-between gap-2 text-xs">
                    <span class="font-bold text-tvuBlue">Chunk #${String(chunk.chunk_index).padStart(3, "0")} • Trang ${chunk.page_number}</span>
                    <span class="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-mono text-[11px] font-semibold">FAISS ID: ${chunk.faiss_id}</span>
                </div>
                <p class="text-xs text-slate-700 leading-relaxed whitespace-pre-line">${escapeHtml(chunk.content)}</p>
            </div>
        `).join("");

    } catch (error) {
        console.error(error);
        grid.innerHTML = `<div class="col-span-full py-8 text-center text-xs text-red-500">Lỗi khi tải dữ liệu Chunks.</div>`;
    }
}

// =========================================================================
// 5. ĐIỀU HƯỚNG TAB & TIỆN ÍCH
// =========================================================================
function switchAdminTab(tabName) {
    const sections = ["analytics", "documents", "chunks"];
    const titles = {
        analytics: ["Thống kê Chủ đề & Nhu cầu Tra cứu của Sinh viên", "Phân loại tự động từ lịch sử hội thoại để nắm bắt thông tin học vụ được quan tâm nhất"],
        documents: ["Quản lý Văn bản Quy chế & Nạp Tri thức (OCR)", "Upload PDF quy chế mới, tự động tách trang và đồng bộ vector vào FAISS"],
        chunks: ["Kiểm tra Vector Chunks (FAISS Inspector)", "Đối chiếu nội dung văn bản đã phân mảnh và chỉ mục nhúng"]
    };

    sections.forEach(sec => {
        const sectionEl = document.getElementById(`section-${sec}`);
        const navEl = document.getElementById(`nav-${sec}`);

        if (sec === tabName) {
            if (sectionEl) sectionEl.classList.remove("hidden");
            if (navEl) {
                navEl.classList.add("bg-slate-800", "text-white", "border-l-2", "border-tvuGreen", "font-semibold");
                navEl.classList.remove("text-slate-300", "font-medium");
            }
        } else {
            if (sectionEl) sectionEl.classList.add("hidden");
            if (navEl) {
                navEl.classList.remove("bg-slate-800", "text-white", "border-l-2", "border-tvuGreen", "font-semibold");
                navEl.classList.add("text-slate-300", "font-medium");
            }
        }
    });

    const titleEl = document.getElementById("admin-page-title");
    const subTitleEl = document.getElementById("admin-page-subtitle");
    if (titleEl) titleEl.textContent = titles[tabName][0];
    if (subTitleEl) subTitleEl.textContent = titles[tabName][1];

    const filterEl = document.getElementById("analytics-filters");
    if (filterEl) {
        filterEl.style.display = tabName === "analytics" ? "flex" : "none";
    }

    if (window.innerWidth < 1024) {
        toggleAdminSidebar();
    }
}

function toggleAdminSidebar() {
    const sidebar = document.getElementById("admin-sidebar");
    const backdrop = document.getElementById("admin-sidebar-backdrop");
    if (sidebar) sidebar.classList.toggle("-translate-x-full");
    if (backdrop) backdrop.classList.toggle("hidden");
}

function escapeHtml(str) {
    if (!str) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}
