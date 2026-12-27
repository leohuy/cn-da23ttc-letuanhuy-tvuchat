// Phân hệ thống kê chủ đề hỏi đáp, biểu đồ Chart.js và cảnh báo câu hỏi thiếu nguồn
(function (TVU) {
    const { API_BASE_URL } = TVU.config;
    const { escapeHtml, adminAuthFetch } = TVU.utils;
    let analyticsAbortController = null;

    async function loadTopicAnalytics() {
        const state = TVU.adminState;
        const cohortEl = document.getElementById("filter-cohort");
        const periodEl = document.getElementById("filter-period");
        const cohort = cohortEl ? cohortEl.value : "ALL";
        const period = periodEl ? periodEl.value : "30d";

        if (analyticsAbortController) {
            analyticsAbortController.abort();
        }
        analyticsAbortController = new AbortController();

        try {
            const res = await adminAuthFetch(
                `${API_BASE_URL}/admin/analytics/topics?cohort=${encodeURIComponent(cohort)}&period=${encodeURIComponent(period)}`,
                { signal: analyticsAbortController.signal }
            );
            const data = await res.json();

            if (!res.ok) {
                TVU.ui.showToast(data.detail || "Không thể tải dữ liệu thống kê.", "error");
                return;
            }

            const kpis = data.kpis;
            if (kpis) {
                const totalEl = document.getElementById("kpi-total-queries");
                if (totalEl) totalEl.textContent = kpis.total_queries;

                const activeStudentsEl = document.getElementById("kpi-active-students");
                if (activeStudentsEl) activeStudentsEl.textContent = kpis.active_students || 0;

                const totalDocsEl = document.getElementById("kpi-total-docs");
                if (totalDocsEl) totalDocsEl.textContent = kpis.total_docs || 0;

                const totalChunksEl = document.getElementById("kpi-total-chunks");
                if (totalChunksEl) totalChunksEl.textContent = `${kpis.total_chunks || 0} đoạn`;

                const topTopicNameEl = document.getElementById("kpi-top-topic-name");
                if (topTopicNameEl) topTopicNameEl.textContent = kpis.top_topic_name || "Chưa có dữ liệu";

                const topTopicPercentEl = document.getElementById("kpi-top-topic-percent");
                if (topTopicPercentEl) topTopicPercentEl.textContent = `${kpis.top_topic_percent || 0}%`;

                const topTopicCountEl = document.getElementById("kpi-top-topic-count");
                if (topTopicCountEl) topTopicCountEl.textContent = kpis.top_topic_count || 0;

                const gapsCountEl = document.getElementById("kpi-knowledge-gaps");
                const computedGapsCount = kpis.knowledge_gaps_count !== undefined
                    ? kpis.knowledge_gaps_count
                    : (data.knowledge_gaps ? data.knowledge_gaps.length : 0);
                state.knowledgeGapsCount = computedGapsCount;
                if (gapsCountEl) {
                    gapsCountEl.textContent = computedGapsCount;
                }
            }

            state.lastAnalyticsData = data;
            state.knowledgeGapsList = Array.isArray(data.knowledge_gaps) ? data.knowledge_gaps : [];
            state.analyticsDirty = false;
            state.topicAnalyticsList = data.topics || [];
            if (state.topicAnalyticsList.length > 0 && !state.topicAnalyticsList.some((t) => t.id === state.selectedTopicId)) {
                state.selectedTopicId = state.topicAnalyticsList[0].id;
            }

            renderCharts(state.topicAnalyticsList);
            renderKnowledgeGaps(state.knowledgeGapsList);
            renderTopicSelectorList();
            if (state.selectedTopicId) {
                renderTrendingQuestionsTable(state.selectedTopicId);
            }
        } catch (error) {
            if (error.name === "AbortError") return;
            if (error.message !== "Unauthorized" && error.message !== "Forbidden") {
                console.error("Analytics Load Error:", error);
                TVU.ui.showToast("Lỗi kết nối API thống kê chủ đề.", "error");
            }
        }
    }

    function renderKnowledgeGaps(gaps) {
        const container = document.getElementById("knowledge-gaps-list");
        if (!container) return;

        if (!gaps || gaps.length === 0) {
            container.innerHTML = `
                <div class="py-8 text-center text-sm text-slate-500">
                    Không có câu hỏi nào thiếu văn bản đối chiếu.
                </div>
            `;
            return;
        }

        const rowsHtml = gaps.map((gap) => `
            <tr class="hover:bg-slate-50 transition-colors">
                <td class="py-3 pr-3 align-top">
                    <p class="text-sm text-slate-800 leading-relaxed line-clamp-2">${escapeHtml(gap.question)}</p>
                </td>
                <td class="py-3 px-2 text-center text-sm text-slate-600 align-top tabular-nums">${escapeHtml(gap.cohort)}</td>
                <td class="py-3 px-2 text-right text-sm font-semibold text-slate-900 align-top tabular-nums">${gap.count || 1}</td>
                <td class="py-2.5 pl-2 pr-1 text-right align-top">
                    <button type="button"
                        data-action="resolve-gap"
                        data-question="${escapeHtml(gap.question)}"
                        title="Đánh dấu đã xử lý"
                        aria-label="Đánh dấu đã xử lý"
                        class="p-1.5 rounded-md text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition-colors">
                        <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                            <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                    </button>
                </td>
            </tr>
        `).join("");

        container.innerHTML = `
            <table class="w-full text-left border-collapse">
                <thead class="sticky top-0 bg-white border-b border-slate-200 text-[13px] font-medium text-slate-500">
                    <tr>
                        <th class="py-2 pr-3 font-medium">Câu hỏi</th>
                        <th class="py-2 px-2 text-center font-medium w-16">Khóa</th>
                        <th class="py-2 px-2 text-right font-medium w-14">Lượt</th>
                        <th class="py-2 pl-2 pr-1 text-right font-medium w-10"></th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                    ${rowsHtml}
                </tbody>
            </table>
        `;
    }

    async function resolveKnowledgeGap(questionText) {
        const cleanQ = (questionText || "").trim();
        if (!cleanQ) return;

        const confirmed = await TVU.ui.showConfirm({
            title: "Đánh dấu đã xử lý?",
            message: `Ẩn câu hỏi "${cleanQ.length > 90 ? cleanQ.slice(0, 90) + "..." : cleanQ}" khỏi danh sách câu hỏi thiếu tài liệu.`,
            confirmText: "Đã xử lý",
            cancelText: "Hủy",
            type: "info"
        });
        if (!confirmed) return;

        const state = TVU.adminState;
        const normTarget = cleanQ.replace(/\s+/g, " ").toLowerCase();
        const prevList = Array.isArray(state.knowledgeGapsList) ? [...state.knowledgeGapsList] : [];
        const prevCount = typeof state.knowledgeGapsCount === "number" ? state.knowledgeGapsCount : prevList.length;

        // Cập nhật lạc quan (Optimistic UI): ẩn dòng và giảm KPI ngay lập tức
        const nextList = prevList.filter(
            (item) => (item.question || "").trim().replace(/\s+/g, " ").toLowerCase() !== normTarget
        );
        const removed = nextList.length < prevList.length;
        const nextCount = removed ? Math.max(0, prevCount - 1) : prevCount;

        state.knowledgeGapsList = nextList;
        state.knowledgeGapsCount = nextCount;
        const gapsCountEl = document.getElementById("kpi-knowledge-gaps");
        if (gapsCountEl) gapsCountEl.textContent = nextCount;
        renderKnowledgeGaps(nextList);

        try {
            const res = await adminAuthFetch(`${API_BASE_URL}/admin/analytics/knowledge-gaps/resolve`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ question: cleanQ })
            });
            const data = await res.json();

            if (!res.ok) {
                // Hoàn tác nếu server báo lỗi
                state.knowledgeGapsList = prevList;
                state.knowledgeGapsCount = prevCount;
                if (gapsCountEl) gapsCountEl.textContent = prevCount;
                renderKnowledgeGaps(prevList);
                TVU.ui.showToast(data.detail || "Không thể đánh dấu câu hỏi đã xử lý.", "error");
                return;
            }

            TVU.ui.showToast(data.message || "Đã đánh dấu câu hỏi là đã xử lý.", "success");
            // Nếu danh sách hiển thị cạn nhưng tổng số vẫn còn câu khác đang chờ -> tải nhẹ ngầm để lấp chỗ trống
            if (nextList.length === 0 && nextCount > 0) {
                loadTopicAnalytics();
            }
        } catch (error) {
            state.knowledgeGapsList = prevList;
            state.knowledgeGapsCount = prevCount;
            if (gapsCountEl) gapsCountEl.textContent = prevCount;
            renderKnowledgeGaps(prevList);
            if (error.message !== "Unauthorized" && error.message !== "Forbidden") {
                console.error("Resolve Gap Error:", error);
                TVU.ui.showToast("Lỗi kết nối khi cập nhật trạng thái câu hỏi.", "error");
            }
        }
    }

    function renderCharts(topics) {
        const state = TVU.adminState;
        const safeTopics = topics || [];
        const canvas = document.getElementById("topicBarChart");
        if (!canvas || typeof window.Chart === "undefined") return;

        const barCtx = canvas.getContext("2d");
        if (state.topicBarChartInstance) {
            state.topicBarChartInstance.destroy();
        }

        const tvuBarValueLabelsPlugin = {
            id: "tvuBarValueLabels",
            afterDatasetsDraw(chart) {
                const { ctx } = chart;
                const meta = chart.getDatasetMeta(0);
                if (!meta || !meta.data) return;

                ctx.save();
                ctx.font = "500 13px Inter, sans-serif";
                ctx.fillStyle = "#334155";
                ctx.textBaseline = "middle";
                ctx.textAlign = "left";

                meta.data.forEach((bar, i) => {
                    const topic = safeTopics[i];
                    if (!topic) return;
                    ctx.fillText(`${topic.count} (${topic.percent}%)`, bar.x + 8, bar.y);
                });

                ctx.restore();
            }
        };

        state.topicBarChartInstance = new Chart(barCtx, {
            type: "bar",
            data: {
                labels: safeTopics.map((t) => t.shortName),
                datasets: [{
                    label: "Số lượt câu hỏi",
                    data: safeTopics.map((t) => t.count),
                    backgroundColor: "#0054A6",
                    hoverBackgroundColor: "#003B73",
                    borderRadius: 2,
                    barThickness: 20
                }]
            },
            plugins: [tvuBarValueLabelsPlugin],
            options: {
                indexAxis: "y",
                responsive: true,
                maintainAspectRatio: false,
                layout: {
                    padding: { right: 96, top: 4, bottom: 0 }
                },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => ` ${ctx.raw} câu hỏi (${safeTopics[ctx.dataIndex] ? safeTopics[ctx.dataIndex].percent : 0}%)`
                        }
                    }
                },
                scales: {
                    x: {
                        beginAtZero: true,
                        border: { display: false },
                        grid: { color: "#f1f5f9" },
                        ticks: {
                            maxTicksLimit: 5,
                            maxRotation: 0,
                            minRotation: 0,
                            precision: 0,
                            font: { family: "Inter", size: 12 },
                            color: "#64748b"
                        }
                    },
                    y: {
                        grid: { display: false },
                        ticks: { font: { family: "Inter", size: 13, weight: "500" }, color: "#1e293b" }
                    }
                },
                onClick: (_, elements) => {
                    if (elements.length > 0 && safeTopics[elements[0].index]) {
                        selectTopicDetail(safeTopics[elements[0].index].id);
                    }
                }
            }
        });
    }

    function renderTopicSelectorList() {
        const state = TVU.adminState;
        const container = document.getElementById("topic-selector-list");
        if (!container) return;

        if (state.topicAnalyticsList.length === 0) {
            container.innerHTML = `<div class="p-4 text-center text-sm text-slate-400">Chưa có dữ liệu chủ đề.</div>`;
            return;
        }

        container.innerHTML = state.topicAnalyticsList.map((topic, index) => {
            const isSelected = String(topic.id) === String(state.selectedTopicId);
            const cardStyle = isSelected
                ? "border-tvuBlue bg-blue-50/50"
                : "border-slate-200 hover:border-slate-300 bg-white";

            return `
                <button type="button" data-topic-id="${escapeHtml(topic.id)}"
                    class="w-full text-left px-4 py-3.5 rounded-lg border transition-colors ${cardStyle}">
                    <div class="flex items-center justify-between gap-3 mb-2">
                        <span class="text-sm ${isSelected ? "font-semibold text-tvuBlue" : "font-medium text-slate-800"} truncate">${index + 1}. ${escapeHtml(topic.name)}</span>
                        <span class="text-sm font-semibold text-slate-700 shrink-0 tabular-nums">${topic.count} <span class="text-[13px] font-normal text-slate-500">(${topic.percent}%)</span></span>
                    </div>
                    <div class="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                        <div class="h-full bg-tvuBlue rounded-full transition-all duration-300" style="width: ${topic.percent}%;"></div>
                    </div>
                </button>
            `;
        }).join("");
    }

    function selectTopicDetail(topicId) {
        TVU.adminState.selectedTopicId = topicId;
        renderTopicSelectorList();
        renderTrendingQuestionsTable(topicId);
    }

    function renderTrendingQuestionsTable(topicId) {
        const list = TVU.adminState.topicAnalyticsList;
        const topic = list.find((t) => String(t.id) === String(topicId)) || list[0];
        if (!topic) return;

        const index = list.findIndex((t) => t.id === topic.id) + 1;
        const headingEl = document.getElementById("selected-topic-heading");
        const badgeEl = document.getElementById("selected-topic-badge");
        const questionCount = topic.questions ? topic.questions.length : 0;

        if (headingEl) headingEl.textContent = `${index}. ${topic.name}`;
        if (badgeEl) badgeEl.textContent = `${questionCount} câu hỏi, ${topic.count} lượt`;

        const tbody = document.getElementById("trending-questions-tbody");
        if (!tbody) return;

        if (!topic.questions || topic.questions.length === 0) {
            tbody.innerHTML = `<tr><td colspan="2" class="py-8 text-center text-sm text-slate-400">Chưa có câu hỏi nào thuộc chủ đề này trong bộ lọc hiện tại.</td></tr>`;
            return;
        }

        tbody.innerHTML = topic.questions.map((q, idx) => {
            const actionText = q.action || "";
            const isHot = q.count >= 10 || actionText.includes("Hỏi nhiều") || actionText.includes("Ghim");
            const hotBadgeHtml = isHot
                ? `<span class="inline-block mt-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-xs font-medium whitespace-nowrap">Hỏi nhiều</span>`
                : "";

            return `
                <tr class="hover:bg-slate-50/80 transition-colors">
                    <td class="py-3 pr-3 align-top">
                        <div class="flex items-start gap-2.5">
                            <span class="text-sm font-medium text-slate-400 w-6 shrink-0 tabular-nums">${idx + 1}.</span>
                            <div class="min-w-0 flex-1">
                                <p class="text-sm text-slate-800 leading-relaxed">${escapeHtml(q.text)}</p>
                                ${hotBadgeHtml}
                            </div>
                        </div>
                    </td>
                    <td class="py-3 pl-3 text-right align-top whitespace-nowrap">
                        <span class="text-sm font-semibold text-tvuBlue tabular-nums">${q.count}</span>
                    </td>
                </tr>
            `;
        }).join("");
    }

    function initAnalyticsEvents() {
        const cohortSelect = document.getElementById("filter-cohort");
        const periodSelect = document.getElementById("filter-period");
        if (cohortSelect) {
            cohortSelect.addEventListener("change", () => loadTopicAnalytics());
        }
        if (periodSelect) {
            periodSelect.addEventListener("change", () => loadTopicAnalytics());
        }

        const topicListEl = document.getElementById("topic-selector-list");
        if (topicListEl) {
            topicListEl.addEventListener("click", (e) => {
                const btn = e.target.closest("[data-topic-id]");
                if (!btn) return;
                selectTopicDetail(btn.dataset.topicId);
            });
        }

        const gapsListEl = document.getElementById("knowledge-gaps-list");
        if (gapsListEl) {
            gapsListEl.addEventListener("click", (e) => {
                const resolveBtn = e.target.closest('[data-action="resolve-gap"]');
                if (!resolveBtn) return;
                resolveKnowledgeGap(resolveBtn.dataset.question);
            });
        }
    }

    TVU.adminAnalytics = {
        loadTopicAnalytics,
        renderKnowledgeGaps,
        resolveKnowledgeGap,
        renderCharts,
        renderTopicSelectorList,
        selectTopicDetail,
        renderTrendingQuestionsTable,
        initAnalyticsEvents
    };
})(window.TVU = window.TVU || {});

