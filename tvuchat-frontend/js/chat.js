// Điều phối trang Hỏi đáp: Khởi tạo phiên (Guest/Auth), gửi câu hỏi và xử lý luồng SSE
(function (TVU) {
    const { API_BASE_URL } = TVU.config;
    const { escapeHtml, authFetch } = TVU.utils;

    const state = (TVU.chatState = {
        currentConversationId: null,
        isStreaming: false,
        abortController: null,
        isGuestMode: false
    });

    function setupGuestUI() {
        document.getElementById("user-fullname").textContent = "Khách vãng lai";
        document.getElementById("user-khoa-badge").textContent = "Công khai";
        document.getElementById("user-avatar").textContent = "KH";
        const roleLabelEl = document.getElementById("user-role-label");
        if (roleLabelEl) roleLabelEl.textContent = "Chế độ khách";
        const logoutBtn = document.getElementById("btn-logout");
        if (logoutBtn) logoutBtn.setAttribute("title", "Đăng nhập");
        document.getElementById("welcome-heading").textContent = "Tra cứu quy chế và công tác học vụ";

        const listContainer = document.getElementById("conversation-list");
        if (listContainer) {
            listContainer.innerHTML = `
                <div class="p-3 rounded-lg bg-slate-800/80 border border-slate-700/80 text-xs text-slate-300 space-y-2 leading-relaxed">
                    <p class="font-semibold text-white">Chế độ khách</p>
                    <p class="text-slate-400">Đang tra cứu trên văn bản công khai chung. Đăng nhập tài khoản trường để lưu lịch sử và lọc theo khóa tuyển sinh.</p>
                    <a href="index.html"
                        class="block w-full text-center py-1.5 px-3 rounded-md bg-tvuBlue hover:bg-blue-600 text-white font-medium transition-colors">
                        Đăng nhập hoặc đăng ký
                    </a>
                </div>
            `;
        }
    }

    function populateUserProfile(userInfo) {
        const fullName = userInfo.full_name || "Sinh viên TVU";
        const khoa = userInfo.khoa_tuyen_sinh || "ALL";
        const role = TVU.session.getUserRole();
        const roleMap = {
            ADMIN: "Quản trị viên",
            LECTURER: "Giảng viên",
            STUDENT: "Sinh viên chính quy"
        };

        document.getElementById("user-fullname").textContent = fullName;
        document.getElementById("user-khoa-badge").textContent = khoa === "ALL" ? "Tất cả" : khoa;
        const roleLabelEl = document.getElementById("user-role-label");
        if (roleLabelEl) roleLabelEl.textContent = roleMap[role] || "Sinh viên chính quy";
        const logoutBtn = document.getElementById("btn-logout");
        if (logoutBtn) logoutBtn.setAttribute("title", "Đăng xuất");
        document.getElementById("welcome-heading").textContent = `Tra cứu quy chế học vụ, ${fullName}`;

        const initials = fullName.split(" ").filter(Boolean).map((w) => w[0]).slice(-2).join("").toUpperCase();
        document.getElementById("user-avatar").textContent = initials || "SV";

        const switchAdminBtn = document.getElementById("btn-switch-admin");
        if (switchAdminBtn && role === "ADMIN") {
            switchAdminBtn.classList.remove("hidden");
            switchAdminBtn.classList.add("inline-flex");
        }
    }

    function handleLogout() {
        TVU.session.clearAuthSession();
        window.location.href = "index.html";
    }

    function startNewChat() {
        if (state.isStreaming) {
            stopStreaming();
        }
        state.currentConversationId = null;
        document.getElementById("chat-header-title").textContent = "Phiên tra cứu mới";
        document.getElementById("messages-list").innerHTML = "";
        document.getElementById("messages-list").classList.add("hidden");
        document.getElementById("empty-state").classList.remove("hidden");

        TVU.chatSidebar.closeSidebarOnMobile();
        TVU.chatSidebar.loadConversations();
        document.getElementById("message-input").focus();
    }

    function stopStreaming() {
        if (state.abortController) {
            state.abortController.abort();
        }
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

    function appendUserBubble(text) {
        const messagesList = document.getElementById("messages-list");
        const wrapper = document.createElement("div");
        wrapper.className = "flex justify-end";
        wrapper.innerHTML = `
            <div class="max-w-[85%] sm:max-w-[75%] bg-sky-100 text-slate-800 px-4 py-3 rounded-2xl rounded-tr-sm shadow-sm border border-sky-200/70 text-sm leading-relaxed whitespace-pre-wrap">${escapeHtml(text)}</div>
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
            <img src="assets/tvu-logo.jpg" alt="TVUCHAT"
                class="w-8 h-8 rounded-full bg-white border border-slate-200 p-0.5 object-contain shrink-0 mt-0.5">
            <div class="flex-1 min-w-0 bg-white border border-slate-200 px-4 py-3 rounded-xl rounded-tl-sm">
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

    function convertLatexExprToPlainText(expr) {
        let out = expr || "";
        // Chuyển đổi lặp để xử lý \text{...} và \frac{a}{b} đơn giản
        for (let i = 0; i < 3; i++) {
            out = out.replace(/\\text\{([^{}]*)\}/g, "$1");
            out = out.replace(/\\mathrm\{([^{}]*)\}/g, "$1");
            out = out.replace(/\\textbf\{([^{}]*)\}/g, "**$1**");
            out = out.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "($1) / ($2)");
        }
        return out
            .replace(/\\times/g, "×")
            .replace(/\\div/g, "÷")
            .replace(/\\cdot/g, "·")
            .replace(/\\geq|\\ge/g, "≥")
            .replace(/\\leq|\\le/g, "≤")
            .replace(/\\neq|\\ne/g, "≠")
            .replace(/\\approx/g, "≈")
            .replace(/\\pm/g, "±")
            .replace(/\\%/g, "%")
            .replace(/\\left|\\right/g, "")
            .replace(/\\[,;!]/g, " ")
            .replace(/\\quad|\\qquad/g, " ")
            .replace(/[ \t]{2,}/g, " ")
            .trim();
    }

    function normalizePlainMath(markdownText) {
        if (!markdownText || (!markdownText.includes("$") && !markdownText.includes("\\"))) {
            return markdownText || "";
        }
        let result = markdownText.replace(/\$\$([\s\S]*?)\$\$/g, (_, expr) => convertLatexExprToPlainText(expr));
        result = result.replace(/\$([^$\n]+)\$/g, (full, expr) => {
            if (!/\\[a-zA-Z%]/.test(expr)) return full;
            return convertLatexExprToPlainText(expr);
        });
        result = result.replace(/\\\[([\s\S]*?)\\\]/g, (_, expr) => convertLatexExprToPlainText(expr));
        result = result.replace(/\\\(([\s\S]*?)\\\)/g, (_, expr) => convertLatexExprToPlainText(expr));
        return result;
    }

    function renderMarkdownToElement(element, markdownText) {
        const cleanedMarkdown = normalizePlainMath(markdownText || "");
        const rawHtml = marked.parse(cleanedMarkdown);
        element.innerHTML = DOMPurify.sanitize(rawHtml);
    }

    function scrollToBottom() {
        const container = document.getElementById("messages-container");
        if (container) container.scrollTop = container.scrollHeight;
    }

    async function sendMessageStream(messageText) {
        state.isStreaming = true;
        toggleStreamingControls(true);

        document.getElementById("empty-state").classList.add("hidden");
        const messagesList = document.getElementById("messages-list");
        messagesList.classList.remove("hidden");

        if (!state.currentConversationId) {
            document.getElementById("chat-header-title").textContent = messageText.slice(0, 50);
        }

        appendUserBubble(messageText);
        const botElements = appendBotBubblePlaceholder(true);
        scrollToBottom();

        state.abortController = new AbortController();
        let accumulatedMarkdown = "";

        try {
            const response = await authFetch(`${API_BASE_URL}/chat/send-message-stream`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    message: messageText,
                    conversation_id: state.currentConversationId
                }),
                signal: state.abortController.signal
            }, state.isGuestMode);

            if (!response.ok) {
                let errDetail = "";
                try {
                    const errJson = await response.json();
                    if (typeof errJson.detail === "string") {
                        errDetail = errJson.detail;
                    }
                } catch (_) {
                    errDetail = "";
                }
                const displayMsg = errDetail || (
                    response.status === 429
                        ? "Bạn đã vượt quá giới hạn lượt hỏi cho phép. Vui lòng thử lại sau."
                        : `Không nhận được phản hồi từ máy chủ (mã lỗi ${response.status}).`
                );
                botElements.contentEl.innerHTML = `<span class="text-amber-700 text-sm">${escapeHtml(displayMsg)}</span>`;
                scrollToBottom();
                return;
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder("utf-8");
            let sseBuffer = "";

            const handleSseBlock = (eventBlock) => {
                const line = eventBlock.trim();
                if (!line.startsWith("data:")) return;

                const jsonStr = line.replace(/^data:\s*/, "");
                try {
                    const data = JSON.parse(jsonStr);

                    if (data.type === "init") {
                        const isNew = !state.currentConversationId;
                        state.currentConversationId = data.conversation_id;
                        if (isNew) {
                            TVU.chatSidebar.loadConversations();
                        }
                    } else if (data.type === "content") {
                        if (!botElements.contentEl.classList.contains("streaming-cursor")) {
                            botElements.contentEl.classList.add("streaming-cursor");
                        }
                        accumulatedMarkdown += data.text;
                        renderMarkdownToElement(botElements.contentEl, accumulatedMarkdown);
                        scrollToBottom();
                    } else if (data.type === "citations") {
                        if (data.citations && data.citations.length > 0) {
                            TVU.chatCitations.renderCitationBadges(botElements.citationsEl, data.citations);
                            scrollToBottom();
                        }
                    } else if (data.type === "error") {
                        const errText = escapeHtml(data.message || "Không thể tạo phản hồi lúc này.");
                        botElements.contentEl.innerHTML = `<span class="text-red-600 text-sm">${errText}</span>`;
                        scrollToBottom();
                    }
                } catch (parseErr) {
                    console.warn("Bỏ qua gói SSE chưa hoàn chỉnh:", jsonStr);
                }
            };

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                sseBuffer += decoder.decode(value, { stream: true });
                const events = sseBuffer.split(/\r?\n\r?\n/);
                sseBuffer = events.pop();

                for (const eventBlock of events) {
                    handleSseBlock(eventBlock);
                }
            }

            sseBuffer += decoder.decode();
            if (sseBuffer.trim()) {
                handleSseBlock(sseBuffer);
            }
        } catch (error) {
            if (error.name === "AbortError") {
                accumulatedMarkdown += "\n\n*Đã dừng phản hồi.*";
                renderMarkdownToElement(botElements.contentEl, accumulatedMarkdown);
            } else if (error.message !== "Unauthorized") {
                console.error("Lỗi Streaming:", error);
                botElements.contentEl.innerHTML = `<span class="text-red-600 text-sm">Không nhận được phản hồi từ máy chủ. Vui lòng gửi lại câu hỏi.</span>`;
            }
        } finally {
            botElements.contentEl.classList.remove("streaming-cursor");
            state.isStreaming = false;
            state.abortController = null;
            toggleStreamingControls(false);
            TVU.chatSidebar.loadConversations();
        }
    }

    function setupChatEvents() {
        const textarea = document.getElementById("message-input");
        const chatForm = document.getElementById("chat-form");

        if (textarea) {
            textarea.addEventListener("input", function () {
                this.style.height = "auto";
                this.style.height = Math.min(this.scrollHeight, 144) + "px";
            });

            textarea.addEventListener("keydown", function (e) {
                if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
                    e.preventDefault();
                    if (chatForm) chatForm.dispatchEvent(new Event("submit"));
                }
            });
        }

        if (chatForm) {
            chatForm.addEventListener("submit", async (e) => {
                e.preventDefault();
                const messageText = textarea.value.trim();
                if (!messageText || state.isStreaming) return;

                textarea.value = "";
                textarea.style.height = "auto";
                await sendMessageStream(messageText);
            });
        }

        const btnNewChat = document.getElementById("btn-new-chat");
        if (btnNewChat) btnNewChat.addEventListener("click", startNewChat);

        const btnLogout = document.getElementById("btn-logout");
        if (btnLogout) btnLogout.addEventListener("click", handleLogout);

        const btnStop = document.getElementById("btn-stop");
        if (btnStop) btnStop.addEventListener("click", stopStreaming);

        const emptyState = document.getElementById("empty-state");
        if (emptyState) {
            emptyState.addEventListener("click", (e) => {
                const promptBtn = e.target.closest("[data-quick-prompt]");
                if (promptBtn && !state.isStreaming) {
                    sendMessageStream(promptBtn.dataset.quickPrompt);
                }
            });
        }
    }

    document.addEventListener("DOMContentLoaded", () => {
        const token = TVU.session.getAccessToken();
        const userInfo = TVU.session.getUserInfo();

        TVU.chatSidebar.initSidebarEvents();
        TVU.chatCitations.initCitationModalEvents();
        setupChatEvents();

        if (!TVU.session.hasValidSession()) {
            if (token || userInfo) {
                TVU.session.clearAuthSession();
            }
            state.isGuestMode = true;
            setupGuestUI();
            return;
        }

        populateUserProfile(userInfo);
        TVU.chatSidebar.loadConversations();
    });

    TVU.chat = {
        startNewChat,
        appendUserBubble,
        appendBotBubblePlaceholder,
        renderMarkdownToElement,
        scrollToBottom
    };
})(window.TVU = window.TVU || {});
