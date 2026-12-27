// Xuất báo cáo thống kê học vụ chuẩn A4 (phong cách Báo cáo Quản trị Hệ thống hiện đại)
(function (TVU) {
    const { escapeHtml } = TVU.utils;

    function formatDateTimeVN(dateObj) {
        const pad = (n) => String(n).padStart(2, "0");
        return `${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}, ngày ${pad(dateObj.getDate())}/${pad(dateObj.getMonth() + 1)}/${dateObj.getFullYear()}`;
    }

    function formatDateLongVN(dateObj) {
        const pad = (n) => String(n).padStart(2, "0");
        return `Trà Vinh, ngày ${pad(dateObj.getDate())} tháng ${pad(dateObj.getMonth() + 1)} năm ${dateObj.getFullYear()}`;
    }

    function formatDateShortVN(dateObj) {
        const pad = (n) => String(n).padStart(2, "0");
        return `${pad(dateObj.getDate())}/${pad(dateObj.getMonth() + 1)}/${dateObj.getFullYear()}`;
    }

    function formatReportCode(dateObj) {
        const pad = (n) => String(n).padStart(2, "0");
        return `BC-TVUCHAT-${dateObj.getFullYear()}${pad(dateObj.getMonth() + 1)}${pad(dateObj.getDate())}-${pad(dateObj.getHours())}${pad(dateObj.getMinutes())}`;
    }

    function formatDateFilename(dateObj) {
        const pad = (n) => String(n).padStart(2, "0");
        return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())}`;
    }

    function formatVietnameseDate(dateStr) {
        if (!dateStr) return "-";
        const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (!match) return String(dateStr);
        return `${match[3]}/${match[2]}/${match[1]}`;
    }

    function formatKhoaList(appliesToKhoa) {
        const list = Array.isArray(appliesToKhoa)
            ? appliesToKhoa.map((item) => String(item).trim()).filter(Boolean)
            : [String(appliesToKhoa || "").trim()].filter(Boolean);
        if (list.length === 0 || (list.length === 1 && list[0].toUpperCase() === "ALL")) {
            return "Tất cả";
        }
        return list.join(", ");
    }

    function collectTopQuestions(topics, maxItems = 10) {
        const rows = [];
        (topics || []).forEach((topic) => {
            (topic.questions || []).forEach((q) => {
                rows.push({
                    text: q.text || "",
                    topicName: topic.shortName || topic.name || "",
                    cohort: q.cohort || "-",
                    count: Number(q.count) || 0
                });
            });
        });
        rows.sort((a, b) => b.count - a.count);
        return rows.slice(0, maxItems);
    }

    function getChartImageDataUrl() {
        const state = TVU.adminState;
        try {
            if (state.topicBarChartInstance && typeof state.topicBarChartInstance.toBase64Image === "function") {
                return state.topicBarChartInstance.toBase64Image("image/png", 1.0);
            }
            const canvas = document.getElementById("topicBarChart");
            if (canvas && typeof canvas.toDataURL === "function") {
                return canvas.toDataURL("image/png", 1.0);
            }
        } catch (err) {
            console.warn("Khong the chup anh bieu do:", err);
        }
        return "";
    }

    function buildExecutiveSummaryItems(kpis, cohortLabel, periodLabel, activeDocsCount, totalDocsCount) {
        const totalQueries = Number(kpis.total_queries) || 0;
        const activeStudents = Number(kpis.active_students) || 0;
        const topTopicName = kpis.top_topic_name || "Chưa có dữ liệu";
        const topTopicPercent = Number(kpis.top_topic_percent) || 0;
        const citationRate = kpis.citation_rate !== undefined ? kpis.citation_rate : 100;
        const gapsCount = Number(kpis.knowledge_gaps_count) || 0;

        const items = [];
        if (totalQueries > 0) {
            items.push(
                `Trong phạm vi <strong>${escapeHtml(cohortLabel)}</strong> (${escapeHtml(periodLabel.toLowerCase())}), hệ thống ghi nhận <strong>${totalQueries} lượt hỏi đáp</strong> từ <strong>${activeStudents} tài khoản</strong>; nhóm chủ đề được quan tâm nhiều nhất là <strong>${escapeHtml(topTopicName)}</strong> (chiếm <strong>${topTopicPercent}%</strong>).`
            );
        } else {
            items.push(
                `Trong phạm vi <strong>${escapeHtml(cohortLabel)}</strong> (${escapeHtml(periodLabel.toLowerCase())}), chưa phát sinh lượt hỏi đáp mới.`
            );
        }

        items.push(
            `Kho tri thức hiện lưu trữ <strong>${totalDocsCount} phiên bản văn bản</strong> (<strong>${activeDocsCount} đang hiệu lực</strong>, <strong>${Number(kpis.total_chunks) || 0} đoạn văn bản</strong>), tỷ lệ phản hồi của chatbot có kèm trích dẫn nguồn pháp lý đạt <strong>${citationRate}%</strong>.`
        );

        if (gapsCount > 0) {
            items.push(
                `Hệ thống phát hiện <strong>${gapsCount} câu hỏi chưa có văn bản đối chiếu</strong>; đề xuất Phòng Đào tạo rà soát Mục 4 và bổ sung tệp PDF quy chế liên quan để hoàn thiện kho tri thức.`
            );
        } else {
            items.push(
                `Hiện không có câu hỏi tồn đọng nào thiếu văn bản đối chiếu trong phạm vi lọc.`
            );
        }

        return items;
    }

    function buildReportHtml(params) {
        const {
            reportTitleFile,
            reportCode,
            logoUrl,
            exportedAtText,
            exportedDateShort,
            signDateLong,
            exporterName,
            cohortLabel,
            periodLabel,
            kpis,
            topics,
            topQuestions,
            knowledgeGaps,
            documents,
            chartDataUrl
        } = params;

        const totalQueries = Number(kpis.total_queries) || 0;
        const activeDocs = (documents || []).filter((d) => d.status === "PUBLISHED");
        const deprecatedDocs = (documents || []).filter((d) => d.status !== "PUBLISHED");
        const docsToShow = documents || [];

        const summaryHtml = buildExecutiveSummaryItems(
            kpis,
            cohortLabel,
            periodLabel,
            activeDocs.length,
            docsToShow.length
        )
            .map((line) => `<li>${line}</li>`)
            .join("");

        const topicsRowsHtml = (topics || []).length > 0
            ? topics.map((t, idx) => `
                <tr>
                    <td class="col-center">${idx + 1}</td>
                    <td>${escapeHtml(t.name || t.shortName || "")}</td>
                    <td class="col-right num">${Number(t.count) || 0}</td>
                    <td class="col-right num">${Number(t.percent) || 0}%</td>
                </tr>
            `).join("") + `
                <tr class="total-row">
                    <td colspan="2">Tổng cộng</td>
                    <td class="col-right num">${totalQueries}</td>
                    <td class="col-right num">${totalQueries > 0 ? "100%" : "0%"}</td>
                </tr>
            `
            : `<tr><td colspan="4" class="empty-cell">Chưa có dữ liệu thống kê chủ đề trong phạm vi lọc.</td></tr>`;

        const topQuestionsHtml = topQuestions.length > 0
            ? topQuestions.map((q, idx) => `
                <tr>
                    <td class="col-center">${idx + 1}</td>
                    <td>${escapeHtml(q.text)}</td>
                    <td>${escapeHtml(q.topicName)}</td>
                    <td class="col-center nowrap">${escapeHtml(q.cohort)}</td>
                    <td class="col-right num">${q.count}</td>
                </tr>
            `).join("")
            : `<tr><td colspan="5" class="empty-cell">Chưa có câu hỏi nào trong phạm vi lọc hiện tại.</td></tr>`;

        const gapsHtml = (knowledgeGaps || []).length > 0
            ? knowledgeGaps.map((g, idx) => `
                <tr>
                    <td class="col-center">${idx + 1}</td>
                    <td>${escapeHtml(g.question || "")}</td>
                    <td>${escapeHtml(g.topic_name || "")}</td>
                    <td class="col-center nowrap">${escapeHtml(g.cohort || "-")}</td>
                    <td class="col-right num">${Number(g.count) || 1}</td>
                    <td>${escapeHtml(g.action_hint || "Cần bổ sung PDF quy chế")}</td>
                </tr>
            `).join("")
            : `<tr><td colspan="6" class="empty-cell">Không có câu hỏi nào thiếu văn bản đối chiếu trong phạm vi lọc hiện tại.</td></tr>`;

        const docsHtml = docsToShow.length > 0
            ? docsToShow.map((d, idx) => {
                const statusText = d.status === "PUBLISHED"
                    ? "Đang hiệu lực"
                    : d.status === "DEPRECATED"
                        ? "Hết hiệu lực"
                        : (d.status || "-");
                return `
                    <tr>
                        <td class="col-center">${idx + 1}</td>
                        <td class="nowrap"><strong>${escapeHtml(d.decision_number || "")}</strong></td>
                        <td>${escapeHtml(d.title || "")}</td>
                        <td class="col-center nowrap">${escapeHtml(formatVietnameseDate(d.effective_date))}</td>
                        <td class="col-center">${escapeHtml(formatKhoaList(d.applies_to_khoa))}</td>
                        <td class="col-right num">${Number(d.chunk_count) || 0}</td>
                        <td class="col-center nowrap">${escapeHtml(statusText)}</td>
                    </tr>
                `;
            }).join("")
            : `<tr><td colspan="7" class="empty-cell">Chưa có văn bản quy chế nào trong cơ sở dữ liệu.</td></tr>`;

        const chartBlockHtml = chartDataUrl
            ? `<div class="chart-wrap"><img src="${chartDataUrl}" alt="Biểu đồ phân bố câu hỏi theo chủ đề"></div>`
            : "";

        return `<!DOCTYPE html>
<html lang="vi">
<head>
    <meta charset="UTF-8">
    <title>${escapeHtml(reportTitleFile)}</title>
    <style>
        @page {
            size: A4 portrait;
            margin: 16mm 15mm 18mm 20mm;
            @bottom-left {
                content: "TVUCHAT - Báo cáo thống kê học vụ";
                font-family: "Times New Roman", Times, serif;
                font-size: 10pt;
                color: #000000;
            }
            @bottom-right {
                content: "Trang " counter(page) " / " counter(pages);
                font-family: "Times New Roman", Times, serif;
                font-size: 10pt;
                color: #000000;
            }
        }
        * {
            box-sizing: border-box;
            font-family: "Times New Roman", Times, serif;
            color: #000000;
        }
        body {
            margin: 0;
            padding: 0;
            font-family: "Times New Roman", Times, serif;
            color: #000000;
            font-size: 12.5pt;
            line-height: 1.45;
            background: #ffffff;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }
        .header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 16px;
            padding-bottom: 10px;
            border-bottom: 1.5px solid #000000;
        }
        .header-left {
            display: flex;
            align-items: center;
            gap: 12px;
        }
        .header-left img {
            width: 48px;
            height: 48px;
            object-fit: contain;
            border-radius: 50%;
            border: 1px solid #999999;
            padding: 2px;
        }
        .org-name {
            font-size: 12.5pt;
            font-weight: 700;
            color: #000000;
            text-transform: uppercase;
            letter-spacing: 0.2px;
        }
        .org-sub {
            font-size: 11.5pt;
            color: #000000;
            margin-top: 2px;
        }
        .header-right {
            text-align: right;
            font-size: 11pt;
            color: #000000;
            line-height: 1.4;
        }
        .report-badge {
            font-size: 11pt;
            font-weight: 700;
            color: #000000;
            text-transform: uppercase;
        }
        .title-block {
            text-align: center;
            margin: 16px 0 12px 0;
        }
        .title-block h1 {
            margin: 0;
            font-size: 15pt;
            font-weight: 700;
            color: #000000;
            text-transform: uppercase;
            letter-spacing: 0.2px;
        }
        .meta-bar {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 4px 20px;
            background: #f8f9fa;
            border: 1px solid #999999;
            padding: 8px 12px;
            margin-bottom: 14px;
            font-size: 11.5pt;
            color: #000000;
        }
        .meta-bar strong {
            color: #000000;
        }
        .summary-box {
            background: #ffffff;
            border: 1px solid #999999;
            border-left: 3px solid #000000;
            padding: 9px 13px;
            margin-bottom: 15px;
            break-inside: avoid;
        }
        .summary-title {
            font-size: 12pt;
            font-weight: 700;
            color: #000000;
            margin: 0 0 5px 0;
        }
        .summary-list {
            margin: 0;
            padding-left: 18px;
            font-size: 11.5pt;
            color: #000000;
        }
        .summary-list li {
            margin-bottom: 4px;
        }
        .summary-list li:last-child {
            margin-bottom: 0;
        }
        .section {
            margin-bottom: 15px;
        }
        .section-title {
            font-size: 12.5pt;
            font-weight: 700;
            color: #000000;
            border-left: 3px solid #000000;
            padding-left: 8px;
            margin: 0 0 8px 0;
            page-break-after: avoid;
        }
        .kpi-grid {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 8px;
        }
        .kpi-card {
            border: 1px solid #999999;
            padding: 8px 10px;
            background: #ffffff;
            break-inside: avoid;
        }
        .kpi-label {
            font-size: 10.5pt;
            color: #000000;
            margin-bottom: 3px;
        }
        .kpi-value {
            font-size: 16pt;
            font-weight: 700;
            color: #000000;
            font-variant-numeric: tabular-nums;
        }
        .kpi-sub {
            font-size: 10pt;
            color: #000000;
            margin-top: 2px;
        }
        .chart-wrap {
            border: 1px solid #999999;
            padding: 8px;
            margin-bottom: 10px;
            text-align: center;
            break-inside: avoid;
        }
        .chart-wrap img {
            max-width: 100%;
            max-height: 220px;
            object-fit: contain;
        }
        table {
            width: 100%;
            border-collapse: collapse;
            font-size: 11pt;
        }
        thead {
            display: table-header-group;
        }
        tr {
            break-inside: avoid;
        }
        th, td {
            border: 1px solid #444444;
            padding: 5px 7px;
            vertical-align: top;
            text-align: left;
            color: #000000;
        }
        th {
            background: #f2f2f2;
            color: #000000;
            font-weight: 700;
            font-size: 11pt;
        }
        .total-row td {
            background: #f2f2f2;
            font-weight: 700;
            color: #000000;
        }
        .col-center {
            text-align: center;
        }
        .col-right {
            text-align: right;
        }
        .num {
            font-variant-numeric: tabular-nums;
            font-weight: 700;
        }
        .nowrap {
            white-space: nowrap;
        }
        .empty-cell {
            text-align: center;
            color: #000000;
            font-style: italic;
            padding: 10px;
        }
        .footer-sign {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            gap: 24px;
            margin-top: 20px;
            padding-top: 12px;
            border-top: 1px solid #999999;
            break-inside: avoid;
        }
        .privacy-note {
            max-width: 56%;
            font-size: 10.5pt;
            color: #000000;
            font-style: italic;
            line-height: 1.45;
        }
        .signature {
            text-align: center;
            min-width: 220px;
        }
        .signature-date {
            font-size: 11pt;
            font-style: italic;
            color: #000000;
            margin-bottom: 4px;
        }
        .signature-role {
            font-size: 12pt;
            font-weight: 700;
            color: #000000;
        }
        .signature-hint {
            font-size: 10.5pt;
            font-style: italic;
            color: #000000;
            margin-top: 2px;
        }
        .signature-name {
            margin-top: 44px;
            font-size: 12pt;
            font-weight: 700;
            color: #000000;
        }
    </style>
</head>
<body>
    <header class="header">
        <div class="header-left">
            <img src="${escapeHtml(logoUrl)}" alt="Logo Đại học Trà Vinh">
            <div>
                <div class="org-name">Đại học Trà Vinh</div>
                <div class="org-sub">Hệ thống Trợ lý Học vụ TVUCHAT</div>
            </div>
        </div>
        <div class="header-right">
            <div class="report-badge">Báo cáo thống kê hệ thống</div>
            <div>Mã báo cáo: <strong>${escapeHtml(reportCode)}</strong></div>
            <div>Ngày xuất: ${escapeHtml(exportedDateShort)}</div>
        </div>
    </header>

    <div class="title-block">
        <h1>Báo cáo tổng hợp tình hình tra cứu quy chế học vụ</h1>
    </div>

    <div class="meta-bar">
        <div><strong>Phạm vi khóa:</strong> ${escapeHtml(cohortLabel)}</div>
        <div><strong>Khoảng thời gian:</strong> ${escapeHtml(periodLabel)}</div>
        <div><strong>Người lập báo cáo:</strong> ${escapeHtml(exporterName)}</div>
        <div><strong>Thời điểm xuất:</strong> ${escapeHtml(exportedAtText)}</div>
    </div>

    <div class="summary-box">
        <div class="summary-title">Tóm tắt nhanh và đề xuất</div>
        <ul class="summary-list">
            ${summaryHtml}
        </ul>
    </div>

    <section class="section">
        <h2 class="section-title">1. Chỉ số vận hành tổng quan</h2>
        <div class="kpi-grid">
            <div class="kpi-card">
                <div class="kpi-label">Tổng lượt hỏi đáp</div>
                <div class="kpi-value">${totalQueries}</div>
                <div class="kpi-sub">${Number(kpis.active_students) || 0} tài khoản tham gia</div>
            </div>
            <div class="kpi-card">
                <div class="kpi-label">Kho văn bản quy chế</div>
                <div class="kpi-value">${Number(kpis.total_docs) || 0}</div>
                <div class="kpi-sub">${activeDocs.length} hiệu lực, ${Number(kpis.total_chunks) || 0} đoạn</div>
            </div>
            <div class="kpi-card">
                <div class="kpi-label">Tỷ lệ trả lời có trích dẫn</div>
                <div class="kpi-value">${kpis.citation_rate !== undefined ? kpis.citation_rate : 100}%</div>
                <div class="kpi-sub">Chủ đề chính: ${escapeHtml(kpis.top_topic_name || "Chưa có")}</div>
            </div>
            <div class="kpi-card">
                <div class="kpi-label">Câu hỏi thiếu tài liệu</div>
                <div class="kpi-value">${Number(kpis.knowledge_gaps_count) || 0}</div>
                <div class="kpi-sub">Khóa nhiều nhất: ${escapeHtml(kpis.top_cohort || "-")}</div>
            </div>
        </div>
    </section>

    <section class="section">
        <h2 class="section-title">2. Phân bố câu hỏi theo 5 nhóm chủ đề học vụ</h2>
        ${chartBlockHtml}
        <table>
            <thead>
                <tr>
                    <th class="col-center" style="width: 42px;">STT</th>
                    <th>Nhóm chủ đề học vụ</th>
                    <th class="col-right" style="width: 95px;">Số lượt hỏi</th>
                    <th class="col-right" style="width: 85px;">Tỷ trọng</th>
                </tr>
            </thead>
            <tbody>
                ${topicsRowsHtml}
            </tbody>
        </table>
    </section>

    <section class="section">
        <h2 class="section-title">3. Top ${topQuestions.length || 10} câu hỏi được quan tâm nhiều nhất</h2>
        <table>
            <thead>
                <tr>
                    <th class="col-center" style="width: 42px;">STT</th>
                    <th>Nội dung câu hỏi tiêu biểu</th>
                    <th style="width: 135px;">Chủ đề</th>
                    <th class="col-center" style="width: 92px;">Khóa hỏi nhiều</th>
                    <th class="col-right" style="width: 62px;">Lượt</th>
                </tr>
            </thead>
            <tbody>
                ${topQuestionsHtml}
            </tbody>
        </table>
    </section>

    <section class="section">
        <h2 class="section-title">4. Danh sách câu hỏi thiếu tài liệu cần bổ sung</h2>
        <table>
            <thead>
                <tr>
                    <th class="col-center" style="width: 42px;">STT</th>
                    <th>Nội dung câu hỏi chưa có căn cứ</th>
                    <th style="width: 118px;">Chủ đề</th>
                    <th class="col-center" style="width: 58px;">Khóa</th>
                    <th class="col-right" style="width: 52px;">Lượt</th>
                    <th style="width: 150px;">Đề xuất bổ sung</th>
                </tr>
            </thead>
            <tbody>
                ${gapsHtml}
            </tbody>
        </table>
    </section>

    <section class="section">
        <h2 class="section-title">5. Danh mục văn bản quy chế (${docsToShow.length} phiên bản: ${activeDocs.length} hiệu lực, ${deprecatedDocs.length} hết hiệu lực)</h2>
        <table>
            <thead>
                <tr>
                    <th class="col-center" style="width: 42px;">STT</th>
                    <th style="width: 112px;">Số quyết định</th>
                    <th>Tên văn bản quy chế</th>
                    <th class="col-center" style="width: 82px;">Hiệu lực</th>
                    <th class="col-center" style="width: 70px;">Khóa</th>
                    <th class="col-right" style="width: 60px;">Số đoạn</th>
                    <th class="col-center" style="width: 90px;">Trạng thái</th>
                </tr>
            </thead>
            <tbody>
                ${docsHtml}
            </tbody>
        </table>
    </section>

    <footer class="footer-sign">
        <div class="privacy-note">
            Ghi chú bảo mật: Báo cáo chỉ tổng hợp số liệu thống kê ẩn danh và câu hỏi tiêu biểu phục vụ công tác quản lý đào tạo, không trích xuất thông tin cá nhân hay nội dung lịch sử trò chuyện riêng tư của sinh viên và giảng viên.
        </div>
        <div class="signature">
            <div class="signature-date">${escapeHtml(signDateLong)}</div>
            <div class="signature-role">Người lập báo cáo</div>
            <div class="signature-hint">(Ký và ghi rõ họ tên)</div>
            <div class="signature-name">${escapeHtml(exporterName)}</div>
        </div>
    </footer>
</body>
</html>`;
    }

    function printHtmlViaHiddenIframe(htmlContent, suggestedFilename) {
        const existing = document.getElementById("tvu-pdf-print-iframe");
        if (existing) existing.remove();

        const iframe = document.createElement("iframe");
        iframe.id = "tvu-pdf-print-iframe";
        iframe.style.position = "fixed";
        iframe.style.right = "0";
        iframe.style.bottom = "0";
        iframe.style.width = "0";
        iframe.style.height = "0";
        iframe.style.border = "0";
        iframe.style.visibility = "hidden";
        document.body.appendChild(iframe);

        const win = iframe.contentWindow;
        const doc = win.document;
        doc.open();
        doc.write(htmlContent);
        doc.close();

        const originalPageTitle = document.title;
        let printed = false;

        const triggerPrint = () => {
            if (printed) return;
            printed = true;
            document.title = suggestedFilename;

            const cleanup = () => {
                document.title = originalPageTitle;
                setTimeout(() => {
                    if (iframe.parentNode) iframe.remove();
                }, 400);
            };

            win.addEventListener("afterprint", cleanup, { once: true });
            win.focus();
            win.print();

            setTimeout(() => {
                document.title = originalPageTitle;
            }, 3000);
        };

        const imgs = Array.from(doc.querySelectorAll("img"));
        if (imgs.length === 0) {
            setTimeout(triggerPrint, 120);
            return;
        }

        let loadedCount = 0;
        const onImgDone = () => {
            loadedCount += 1;
            if (loadedCount >= imgs.length) {
                setTimeout(triggerPrint, 120);
            }
        };

        imgs.forEach((img) => {
            if (img.complete) {
                onImgDone();
            } else {
                img.addEventListener("load", onImgDone, { once: true });
                img.addEventListener("error", onImgDone, { once: true });
            }
        });

        setTimeout(triggerPrint, 1200);
    }

    async function exportAnalyticsReportPdf() {
        const state = TVU.adminState;
        if (!state.lastAnalyticsData) {
            TVU.ui.showToast("Đang tải dữ liệu thống kê, vui lòng thử lại sau giây lát.", "info");
            if (TVU.adminAnalytics && TVU.adminAnalytics.loadTopicAnalytics) {
                await TVU.adminAnalytics.loadTopicAnalytics();
            }
            if (!state.lastAnalyticsData) return;
        }

        if ((!state.adminDocumentsList || state.adminDocumentsList.length === 0) && TVU.adminDocuments) {
            await TVU.adminDocuments.loadAdminDocuments();
        }

        const now = new Date();
        const cohortEl = document.getElementById("filter-cohort");
        const periodEl = document.getElementById("filter-period");
        const adminNameEl = document.getElementById("admin-fullname");

        const cohortLabel = cohortEl && cohortEl.selectedOptions[0]
            ? cohortEl.selectedOptions[0].textContent.trim()
            : "Tất cả các khóa";
        const periodLabel = periodEl && periodEl.selectedOptions[0]
            ? periodEl.selectedOptions[0].textContent.trim()
            : "30 ngày gần nhất";
        const exporterName = adminNameEl && adminNameEl.textContent.trim()
            ? adminNameEl.textContent.trim()
            : "Quản trị viên";

        const kpis = {
            ...(state.lastAnalyticsData.kpis || {}),
            knowledge_gaps_count: state.knowledgeGapsCount
        };
        const topics = state.topicAnalyticsList || [];
        const topQuestions = collectTopQuestions(topics, 10);
        const knowledgeGaps = state.knowledgeGapsList || [];
        const documents = state.adminDocumentsList || [];
        const logoUrl = new URL("../assets/tvu-logo.jpg", window.location.href).href;
        const reportTitleFile = `Bao_cao_thong_ke_TVUCHAT_${formatDateFilename(now)}`;

        const html = buildReportHtml({
            reportTitleFile,
            reportCode: formatReportCode(now),
            logoUrl,
            exportedAtText: formatDateTimeVN(now),
            exportedDateShort: formatDateShortVN(now),
            signDateLong: formatDateLongVN(now),
            exporterName,
            cohortLabel,
            periodLabel,
            kpis,
            topics,
            topQuestions,
            knowledgeGaps,
            documents,
            chartDataUrl: getChartImageDataUrl()
        });

        printHtmlViaHiddenIframe(html, reportTitleFile);
    }

    function initReportEvents() {
        const exportBtn = document.getElementById("btn-export-report-pdf");
        if (exportBtn) {
            exportBtn.addEventListener("click", () => exportAnalyticsReportPdf());
        }
    }

    TVU.adminReport = {
        exportAnalyticsReportPdf,
        initReportEvents
    };
})(window.TVU = window.TVU || {});
