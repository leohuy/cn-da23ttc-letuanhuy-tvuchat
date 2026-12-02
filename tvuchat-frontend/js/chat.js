// Biến quản lý trạng thái toàn cục của phiên Chat
let currentConversationId = null;
let isStreaming = false;
let abortController = null;


loadConversations();

// =========================================================================
// 1. KHỞI TẠO & KIỂM TRA ĐĂNG NHẬP (ROUTE GUARD)
// =========================================================================
document.addEventListener("DOMContentLoaded", () => {
    const token = getAccessToken();
    const userInfo = getUserInfo();

    // Nếu chưa có Token -> Đẩy về trang Đăng nhập
    if (!token || !userInfo) {
        window.location.href = "index.html";
        return;
    }

    // Hiển thị thông tin Sinh viên lên giao diện
    populateUserProfile(userInfo);

    // Tải danh sách lịch sử cuộc trò chuyện từ Supabase
    loadConversations();

    // Cấu hình tự động giãn chiều cao ô nhập liệu & phím Enter
    setupTextareaBehavior();
});

function populateUserProfile(userInfo) {
    const fullName = userInfo.full_name || "Sinh viên TVU";
    const khoa = userInfo.khoa_tuyen_sinh || "ALL";

    document.getElementById("user-fullname").textContent = fullName;
    document.getElementById("user-khoa-badge").textContent = khoa;
    document.getElementById("header-khoa-label").textContent = khoa;
    document.getElementById("welcome-heading").textContent = `Chào ${fullName}, bạn cần tra cứu quy chế gì hôm nay?`;

    // Lấy chữ cái đầu làm Avatar
    const initials = fullName.split(" ").map(w => w[0]).slice(-2).join("").toUpperCase();
    document.getElementById("user-avatar").textContent = initials || "SV";
}

function handleLogout() {
    clearAuthSession();
    window.location.href = "index.html";
}

// =========================================================================
// 2. HÀM GỌI API CÓ ĐÍNH KÈM JWT TOKEN (WRAPPER)
// =========================================================================
async function authFetch(url, options = {}) {
    const token = getAccessToken();
    const headers = {
        ...options.headers,
        "Authorization": `Bearer ${token}`
    };

    const response = await fetch(url, { ...options, headers });

    // Nếu Token hết hạn hoặc không hợp lệ -> Đăng xuất tự động
    if (response.status === 401) {
        showToast("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", "error");
        clearAuthSession();
        setTimeout(() => { window.location.href = "index.html"; }, 1000);
        throw new Error("Unauthorized");
    }

    return response;
}

// =========================================================================
// 3. QUẢN LÝ LỊCH SỬ CUỘC TRÒ CHUYỆN (SIDEBAR)
// =========================================================================
async function loadConversations() {
    const listContainer = document.getElementById("conversation-list");

    try {
        const res = await authFetch(`${API_BASE_URL}/chat/conversations?limit=30`);
        if (!res.ok) throw new Error("Không thể tải danh sách hội thoại");

        const conversations = await res.json();

        if (conversations.length === 0) {
            listContainer.innerHTML = `
                <div class="text-xs text-slate-500 px-3 py-6 text-center leading-relaxed">
                    Chưa có lịch sử tra cứu nào.<br>Hãy đặt câu hỏi đầu tiên của bạn!
                </div>`;
            return;
        }

        listContainer.innerHTML = conversations.map(conv => {
            const isActive = conv.id === currentConversationId;
            const activeClass = isActive
                ? "bg-slate-800 text-white border-l-2 border-tvuGreen"
                : "text-slate-300 hover:bg-slate-800/60 hover:text-white";

            return `
                <div onclick="selectConversation('${conv.id}', '${escapeHtml(conv.title)}')"
                    class="group flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl cursor-pointer transition-all text-sm ${activeClass}">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <span class="text-slate-400 shrink-0 text-xs">💬</span>
                        <span class="truncate font-medium">${escapeHtml(conv.title)}</span>
                    </div>
                    <button onclick="deleteConversation(event, '${conv.id}')" title="Xóa đoạn chat"
                        class="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-red-400 rounded transition-opacity shrink-0">
                        🗑️
                    </button>
                </div>
            `;
        }).join("");

    } catch (error) {
        if (error.message !== "Unauthorized") {
            console.error(error);
            listContainer.innerHTML = `<div class="text-xs text-red-400 px-2 py-4 text-center">Lỗi tải lịch sử chat</div>`;
        }
    }
}

async function selectConversation(conversationId, title) {
    if (isStreaming) {
        showToast("Vui lòng đợi câu trả lời hiện tại hoàn tất hoặc bấm Dừng.", "info");
        return;
    }

    currentConversationId = conversationId;
    document.getElementById("chat-header-title").textContent = title || "Chi tiết hội thoại";

    // Đóng sidebar trên mobile sau khi chọn
    closeSidebarOnMobile();

    // Cập nhật highlight trên Sidebar
    loadConversations();

    // Chuyển sang khung danh sách tin nhắn
    const emptyState = document.getElementById("empty-state");
    const messagesList = document.getElementById("messages-list");
    emptyState.classList.add("hidden");
    messagesList.classList.remove("hidden");
    messagesList.innerHTML = `<div class="text-center text-xs text-slate-400 py-8">Đang tải nội dung cuộc trò chuyện...</div>`;

    try {
        const res = await authFetch(`${API_BASE_URL}/chat/conversations/${conversationId}/messages`);
        if (!res.ok) throw new Error("Lỗi tải tin nhắn");

        const messages = await res.json();
        messagesList.innerHTML = "";

        messages.forEach(msg => {
            if (msg.sender_type === "USER") {
                appendUserBubble(msg.content);
            } else {
                const botElements = appendBotBubblePlaceholder(false);
                renderMarkdownToElement(botElements.contentEl, msg.content);
                if (msg.citations && msg.citations.length > 0) {
                    renderCitationBadges(botElements.citationsEl, msg.citations);
                }
            }
        });

        scrollToBottom();
    } catch (error) {
        console.error(error);
        showToast("Không thể tải nội dung cuộc trò chuyện này.", "error");
    }
}

async function deleteConversation(event, conversationId) {
    event.stopPropagation(); // Ngăn không kích hoạt sự kiện chọn hội thoại

    const confirmed = await showConfirm({
        title: "Xóa cuộc trò chuyện",
        message: "Bạn có chắc chắn muốn xóa cuộc trò chuyện này không? Toàn bộ lịch sử tin nhắn sẽ bị xóa vĩnh viễn.",
        confirmText: "Xóa ngay",
        cancelText: "Giữ lại",
        type: "danger"
    });
    if (!confirmed) return;

    try {
        const res = await authFetch(`${API_BASE_URL}/chat/conversations/${conversationId}`, {
            method: "DELETE"
        });

        if (!res.ok) throw new Error("Xóa thất bại");

        showToast("Đã xóa cuộc trò chuyện.", "success");

        // Nếu đang mở chính đoạn chat vừa xóa -> Reset về màn hình mới
        if (currentConversationId === conversationId) {
            startNewChat();
        } else {
            loadConversations();
        }
    } catch (error) {
        console.error(error);
        showToast("Lỗi khi xóa cuộc trò chuyện.", "error");
    }
}

function startNewChat() {
    if (isStreaming) {
        stopStreaming();
    }
    currentConversationId = null;
    document.getElementById("chat-header-title").textContent = "Cuộc trò chuyện mới";
    document.getElementById("messages-list").innerHTML = "";
    document.getElementById("messages-list").classList.add("hidden");
    document.getElementById("empty-state").classList.remove("hidden");

    closeSidebarOnMobile();
    loadConversations();
    document.getElementById("message-input").focus();
}

// =========================================================================
// 4. GỬI TIN NHẮN & NHẬN STREAMING CHỮ CHẠY REALTIME (SSE)
// =========================================================================
document.getElementById("chat-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = document.getElementById("message-input");
    const messageText = input.value.trim();

    if (!messageText || isStreaming) return;

    input.value = "";
    input.style.height = "auto";
    await sendMessageStream(messageText);
});

function sendQuickPrompt(promptText) {
    if (isStreaming) return;
    sendMessageStream(promptText);
}

async function sendMessageStream(messageText) {
    isStreaming = true;
    toggleStreamingControls(true);

    // Ẩn màn hình chào nếu đang ở trạng thái mới
    document.getElementById("empty-state").classList.add("hidden");
    const messagesList = document.getElementById("messages-list");
    messagesList.classList.remove("hidden");

    // Nếu là tin nhắn đầu tiên của đoạn chat mới -> Cập nhật tạm tiêu đề Header
    if (!currentConversationId) {
        document.getElementById("chat-header-title").textContent = messageText.slice(0, 50);
    }

    // 1. Vẽ bong bóng tin nhắn của Sinh viên
    appendUserBubble(messageText);

    // 2. Tạo sẵn khung bong bóng tin nhắn của Bot kèm con trỏ nhấp nháy
    const botElements = appendBotBubblePlaceholder(true);
    scrollToBottom();

    abortController = new AbortController();
    let accumulatedMarkdown = "";

    try {
        const response = await authFetch(`${API_BASE_URL}/chat/send-message-stream`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                message: messageText,
                conversation_id: currentConversationId
            }),
            signal: abortController.signal
        });

        if (!response.ok) {
            throw new Error(`HTTP Error: ${response.status}`);
        }

        // 3. Đọc luồng dữ liệu SSE từng chunk qua ReadableStream
        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let sseBuffer = "";

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            sseBuffer += decoder.decode(value, { stream: true });

            // Tách các sự kiện SSE chuẩn kết thúc bằng "\n\n"
            const events = sseBuffer.split("\n\n");
            // Giữ lại phần chưa hoàn chỉnh cuối cùng trong buffer
            sseBuffer = events.pop();

            for (const eventBlock of events) {
                const line = eventBlock.trim();
                if (!line.startsWith("data:")) continue;

                const jsonStr = line.replace(/^data:\s*/, "");
                try {
                    const data = JSON.parse(jsonStr);

                    if (data.type === "init") {
                        // Lưu lại conversation_id mới được tạo từ Backend
                        const isNew = !currentConversationId;
                        currentConversationId = data.conversation_id;
                        if (isNew) {
                            loadConversations(); // Cập nhật danh sách bên Sidebar
                        }
                    }
                    else if (data.type === "content") {
                        // Bật con trỏ nhấp nháy khi chữ đầu tiên bắt đầu đổ về
                        if (!botElements.contentEl.classList.contains("streaming-cursor")) {
                            botElements.contentEl.classList.add("streaming-cursor");
                        }
                        // Cộng dồn chữ chạy realtime và render Markdown
                        accumulatedMarkdown += data.text;
                        renderMarkdownToElement(botElements.contentEl, accumulatedMarkdown);
                        scrollToBottom();
                    }
                    else if (data.type === "citations") {
                        // Hiển thị các thẻ trích dẫn nguồn quy chế
                        if (data.citations && data.citations.length > 0) {
                            renderCitationBadges(botElements.citationsEl, data.citations);
                            scrollToBottom();
                        }
                    }
                } catch (parseErr) {
                    console.warn("Bỏ qua gói SSE chưa hoàn chỉnh:", jsonStr);
                }
            }
        }

    } catch (error) {
        if (error.name === "AbortError") {
            accumulatedMarkdown += "\n\n*(Đã dừng tạo câu trả lời)*";
            renderMarkdownToElement(botElements.contentEl, accumulatedMarkdown);
        } else {
            console.error("Lỗi Streaming:", error);
            botElements.contentEl.innerHTML = `<span class="text-red-500 text-sm">⚠️ Đã xảy ra lỗi kết nối khi nhận phản hồi từ AI. Vui lòng thử lại.</span>`;
        }
    } finally {
        // Gỡ bỏ con trỏ nhấp nháy khi stream kết thúc
        botElements.contentEl.classList.remove("streaming-cursor");
        isStreaming = false;
        abortController = null;
        toggleStreamingControls(false);
        loadConversations();
    }
}

function stopStreaming() {
    if (abortController) {
        abortController.abort();
    }
}

// =========================================================================
// 5. CÁC HÀM VẼ GIAO DIỆN (DOM RENDERING HELPERS)
// =========================================================================
function appendUserBubble(text) {
    const messagesList = document.getElementById("messages-list");
    const wrapper = document.createElement("div");
    wrapper.className = "flex justify-end";
    wrapper.innerHTML = `
        <div class="max-w-[85%] sm:max-w-[75%] bg-sky-100 text-slate-800 px-4 py-3 rounded-2xl rounded-tr-sm shadow-xs border border-sky-200/70 text-sm leading-relaxed whitespace-pre-wrap">${escapeHtml(text)}</div>
    `;
    messagesList.appendChild(wrapper);
}

function appendBotBubblePlaceholder(withCursor = true) {
    const messagesList = document.getElementById("messages-list");
    const wrapper = document.createElement("div");
    wrapper.className = "flex items-start gap-3";

    const initialContent = withCursor
        ? `
            <div class="space-y-2.5 py-0.5">
                <div class="flex items-center gap-2 text-xs font-medium text-tvuBlue">
                    <span class="relative flex h-2 w-2">
                        <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-tvuGreen opacity-75"></span>
                        <span class="relative inline-flex rounded-full h-2 w-2 bg-tvuGreen"></span>
                    </span>
                    <span>Đang tra cứu dữ liệu quy chế...</span>
                </div>
                <div class="space-y-2 animate-pulse">
                    <div class="h-3 bg-slate-200/80 rounded-full w-11/12"></div>
                    <div class="h-3 bg-slate-200/80 rounded-full w-4/5"></div>
                    <div class="h-3 bg-slate-200/70 rounded-full w-3/5"></div>
                </div>
            </div>
        `
        : "";

    wrapper.innerHTML = `
        <div class="w-8 h-8 rounded-xl bg-gradient-to-br from-tvuBlue to-tvuGreen text-white flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 shadow-xs">
            AI
        </div>
        <div class="flex-1 min-w-0 bg-white border border-slate-200 px-4 py-3.5 rounded-2xl rounded-tl-sm shadow-xs">
            <div class="markdown-body text-sm text-slate-800">${initialContent}</div>
            <div class="citations-container flex flex-wrap gap-2 mt-3 pt-2.5 border-t border-slate-100 hidden"></div>
        </div>
    `;

    messagesList.appendChild(wrapper);

    return {
        contentEl: wrapper.querySelector(".markdown-body"),
        citationsEl: wrapper.querySelector(".citations-container")
    };
}

function renderMarkdownToElement(element, markdownText) {
    const rawHtml = marked.parse(markdownText || "");
    element.innerHTML = DOMPurify.sanitize(rawHtml);
}

function renderCitationBadges(containerEl, citations) {
    if (!citations || !Array.isArray(citations) || citations.length === 0) return;

    containerEl.classList.remove("hidden");
    containerEl.innerHTML = "";

    // Gom nhóm các trích dẫn có cùng số Quyết định để tránh lặp khung
    const groupedMap = new Map();
    citations.forEach(cit => {
        const decisionKey = (cit.decision_number || "Quy chế TVU").trim();
        if (!groupedMap.has(decisionKey)) {
            groupedMap.set(decisionKey, {
                decision_number: decisionKey,
                doc_title: cit.doc_title || "Quy chế đào tạo trình độ đại học",
                pages: []
            });
        }
        const pageNum = Number(cit.page_number);
        if (!Number.isNaN(pageNum) && !groupedMap.get(decisionKey).pages.includes(pageNum)) {
            groupedMap.get(decisionKey).pages.push(pageNum);
        }
    });

    groupedMap.forEach(group => {
        // Sắp xếp số trang tăng dần (VD: 3, 5)
        group.pages.sort((a, b) => a - b);
        const pagesText = group.pages.length > 0 ? `Trang ${group.pages.join(", ")}` : "Tài liệu tham khảo";
        group.pagesText = pagesText;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-medium transition-all hover:-translate-y-0.5 shadow-2xs";
        btn.innerHTML = `
            <span>📄</span>
            <span>${escapeHtml(group.decision_number)} — <strong>${escapeHtml(pagesText)}</strong></span>
        `;
        btn.onclick = () => openCitationModal(group);
        containerEl.appendChild(btn);
    });
}

// =========================================================================
// 6. ĐIỀU KHIỂN MODAL TRÍCH DẪN & TIỆN ÍCH UI
// =========================================================================
function openCitationModal(citation) {
    document.getElementById("modal-decision-number").textContent = citation.decision_number || "Văn bản Quy chế TVU";
    document.getElementById("modal-doc-title").textContent = citation.doc_title || "Quy chế đào tạo trình độ đại học";
    document.getElementById("modal-page-number").textContent = citation.pagesText || `Trang ${citation.page_number}`;

    const modal = document.getElementById("citation-modal");
    modal.classList.remove("hidden");
    modal.classList.add("flex");
}

function closeCitationModal() {
    const modal = document.getElementById("citation-modal");
    modal.classList.add("hidden");
    modal.classList.remove("flex");
}

function toggleStreamingControls(streaming) {
    const btnSend = document.getElementById("btn-send");
    const btnStop = document.getElementById("btn-stop");
    if (streaming) {
        btnSend.classList.add("hidden");
        btnStop.classList.remove("hidden");
    } else {
        btnSend.classList.remove("hidden");
        btnStop.classList.add("hidden");
    }
}

function setupTextareaBehavior() {
    const textarea = document.getElementById("message-input");

    // Tự động co giãn chiều cao khi gõ nhiều dòng
    textarea.addEventListener("input", function () {
        this.style.height = "auto";
        this.style.height = Math.min(this.scrollHeight, 144) + "px";
    });

    // Nhấn Enter để gửi, Shift + Enter để xuống dòng
    textarea.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            document.getElementById("chat-form").dispatchEvent(new Event("submit"));
        }
    });
}

function toggleSidebar() {
    const sidebar = document.getElementById("sidebar");
    const backdrop = document.getElementById("sidebar-backdrop");
    sidebar.classList.toggle("-translate-x-full");
    backdrop.classList.toggle("hidden");
}

function closeSidebarOnMobile() {
    if (window.innerWidth < 1024) {
        document.getElementById("sidebar").classList.add("-translate-x-full");
        document.getElementById("sidebar-backdrop").classList.add("hidden");
    }
}

function scrollToBottom() {
    const container = document.getElementById("messages-container");
    container.scrollTop = container.scrollHeight;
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