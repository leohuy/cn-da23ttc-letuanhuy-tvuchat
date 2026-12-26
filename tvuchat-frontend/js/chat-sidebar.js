// Quản lý danh sách lịch sử hội thoại bên Sidebar và đóng/mở thanh bên trên thiết bị di động
(function (TVU) {
    const { API_BASE_URL } = TVU.config;
    const { escapeHtml, authFetch } = TVU.utils;
    let selectConvAbortController = null;

    function toggleSidebar() {
        const sidebar = document.getElementById("sidebar");
        const backdrop = document.getElementById("sidebar-backdrop");
        if (sidebar) sidebar.classList.toggle("-translate-x-full");
        if (backdrop) backdrop.classList.toggle("hidden");
    }

    function closeSidebarOnMobile() {
        if (window.innerWidth < 1024) {
            const sidebar = document.getElementById("sidebar");
            const backdrop = document.getElementById("sidebar-backdrop");
            if (sidebar) sidebar.classList.add("-translate-x-full");
            if (backdrop) backdrop.classList.add("hidden");
        }
    }

    async function loadConversations() {
        const state = TVU.chatState;
        if (!state || state.isGuestMode) return;

        const listContainer = document.getElementById("conversation-list");
        if (!listContainer) return;

        try {
            const res = await authFetch(`${API_BASE_URL}/chat/conversations?limit=30`, {}, state.isGuestMode);
            if (!res.ok) throw new Error("Không thể tải danh sách hội thoại");

            const conversations = await res.json();

            if (conversations.length === 0) {
                listContainer.innerHTML = `
                    <div class="text-xs text-slate-500 px-3 py-6 text-center leading-relaxed">
                        Chưa có phiên tra cứu nào được lưu.
                    </div>`;
                return;
            }

            listContainer.innerHTML = conversations.map((conv) => {
                const isActive = conv.id === state.currentConversationId;
                const activeClass = isActive
                    ? "bg-slate-800 text-white border-l-2 border-tvuGreen"
                    : "text-slate-300 hover:bg-slate-800/60 hover:text-white";

                return `
                    <div data-conv-item="true" data-conv-id="${escapeHtml(conv.id)}" data-conv-title="${escapeHtml(conv.title)}"
                        class="group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg cursor-pointer transition-colors text-sm ${activeClass}">
                        <div class="flex items-center gap-2 min-w-0">
                            <svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5 text-slate-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                                <path stroke-linecap="round" stroke-linejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
                            </svg>
                            <span class="truncate font-medium">${escapeHtml(conv.title)}</span>
                        </div>
                        <button type="button" data-action="delete-conv" data-conv-id="${escapeHtml(conv.id)}" title="Xóa phiên này"
                            class="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-red-400 rounded transition-opacity shrink-0">
                            <svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                                <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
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
        const state = TVU.chatState;
        if (state.isStreaming) {
            TVU.ui.showToast("Vui lòng đợi câu trả lời hiện tại hoàn tất hoặc bấm Dừng.", "info");
            return;
        }

        if (selectConvAbortController) {
            selectConvAbortController.abort();
        }
        selectConvAbortController = new AbortController();
        const { signal } = selectConvAbortController;

        state.currentConversationId = conversationId;
        document.getElementById("chat-header-title").textContent = title || "Chi tiết hội thoại";

        closeSidebarOnMobile();
        loadConversations();

        const emptyState = document.getElementById("empty-state");
        const messagesList = document.getElementById("messages-list");
        emptyState.classList.add("hidden");
        messagesList.classList.remove("hidden");
        messagesList.innerHTML = `<div class="text-center text-xs text-slate-400 py-8">Đang tải nội dung cuộc trò chuyện...</div>`;

        try {
            const res = await authFetch(
                `${API_BASE_URL}/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
                { signal },
                state.isGuestMode
            );
            if (!res.ok) throw new Error("Lỗi tải tin nhắn");

            const messages = await res.json();
            if (state.currentConversationId !== conversationId) return;

            messagesList.innerHTML = "";

            messages.forEach((msg) => {
                if (msg.sender_type === "USER") {
                    TVU.chat.appendUserBubble(msg.content);
                } else {
                    const botElements = TVU.chat.appendBotBubblePlaceholder(false);
                    TVU.chat.renderMarkdownToElement(botElements.contentEl, msg.content);
                    if (msg.citations && msg.citations.length > 0) {
                        TVU.chatCitations.renderCitationBadges(botElements.citationsEl, msg.citations);
                    }
                }
            });

            TVU.chat.scrollToBottom();
        } catch (error) {
            if (error.name === "AbortError" || error.message === "Unauthorized") return;
            console.error(error);
            if (state.currentConversationId === conversationId) {
                messagesList.innerHTML = `<div class="text-center text-xs text-red-500 py-8">Không thể tải nội dung cuộc trò chuyện này.</div>`;
            }
            TVU.ui.showToast("Không thể tải nội dung cuộc trò chuyện này.", "error");
        }
    }

    async function deleteConversation(conversationId) {
        const state = TVU.chatState;
        if (state.isStreaming) {
            TVU.ui.showToast("Vui lòng đợi câu trả lời hiện tại hoàn tất hoặc bấm Dừng.", "info");
            return;
        }
        const confirmed = await TVU.ui.showConfirm({
            title: "Xóa cuộc trò chuyện",
            message: "Bạn có chắc chắn muốn xóa cuộc trò chuyện này không? Toàn bộ lịch sử tin nhắn sẽ bị xóa vĩnh viễn.",
            confirmText: "Xóa ngay",
            cancelText: "Giữ lại",
            type: "danger"
        });
        if (!confirmed) return;

        try {
            const res = await authFetch(`${API_BASE_URL}/chat/conversations/${encodeURIComponent(conversationId)}`, {
                method: "DELETE"
            }, state.isGuestMode);

            if (!res.ok) throw new Error("Xóa thất bại");

            TVU.ui.showToast("Đã xóa cuộc trò chuyện.", "success");

            if (state.currentConversationId === conversationId) {
                TVU.chat.startNewChat();
            } else {
                loadConversations();
            }
        } catch (error) {
            console.error(error);
            TVU.ui.showToast("Lỗi khi xóa cuộc trò chuyện.", "error");
        }
    }

    function initSidebarEvents() {
        document.querySelectorAll('[data-action="toggle-sidebar"]').forEach((el) => {
            el.addEventListener("click", toggleSidebar);
        });

        const listContainer = document.getElementById("conversation-list");
        if (listContainer) {
            listContainer.addEventListener("click", (e) => {
                const deleteBtn = e.target.closest('[data-action="delete-conv"]');
                if (deleteBtn) {
                    e.stopPropagation();
                    deleteConversation(deleteBtn.dataset.convId);
                    return;
                }

                const convItem = e.target.closest('[data-conv-item="true"]');
                if (convItem) {
                    selectConversation(convItem.dataset.convId, convItem.dataset.convTitle);
                }
            });
        }
    }

    TVU.chatSidebar = {
        toggleSidebar,
        closeSidebarOnMobile,
        loadConversations,
        selectConversation,
        deleteConversation,
        initSidebarEvents
    };
})(window.TVU = window.TVU || {});

