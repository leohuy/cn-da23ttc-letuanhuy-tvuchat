import os
import uuid
import json
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse, FileResponse
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_current_user, get_optional_user
from app.core.rate_limiter import enforce_chat_rate_limit
from app.db import models
from app.db.session import SessionLocal
from app.schemas.chat import (
    ChatMessageRequest, 
    ChatMessageResponse, 
    ConversationResponse, 
    MessageDetailResponse
)
from app.services.gemini_service import (
    generate_rag_response,
    generate_rag_response_stream,
    get_cached_rag_response,
)
from app.services.topic_service import classify_academic_topic

router = APIRouter()

def _load_recent_chat_history(db: Session, conversation_id: str, limit: int = 4):
    """Lấy tối đa `limit` tin nhắn gần nhất kèm danh sách trích dẫn để truyền ngữ cảnh nối tiếp."""
    recent_msgs = (
        db.query(models.Message.sender_type, models.Message.content, models.Message.citations)
        .filter(models.Message.conversation_id == conversation_id)
        .order_by(models.Message.id.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "sender_type": s_type,
            "content": content,
            "citations": citations or [],
        }
        for s_type, content, citations in reversed(recent_msgs)
    ]


# 1. API GỬI TIN NHẮN (Hỗ trợ cả Sinh viên/Giảng viên đã đăng nhập & Khách vãng lai)
@router.post("/send-message", response_model=ChatMessageResponse)
def send_message(
    payload: ChatMessageRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_optional_user)
):
    clean_msg = (payload.message or "").strip()
    if not clean_msg:
        raise HTTPException(status_code=400, detail="Nội dung câu hỏi không được để trống.")

    # Chế độ Khách (Guest): hỏi đáp quy chế chung (ALL), không lưu lịch sử
    if current_user is None:
        is_cached = get_cached_rag_response(clean_msg, "ALL", None) is not None
        enforce_chat_rate_limit(request, user_id=None, user_role=None, is_cache_hit=is_cached)
        answer, citations = generate_rag_response(
            query=clean_msg,
            khoa="ALL",
            db=db
        )
        return ChatMessageResponse(
            conversation_id="guest",
            answer=answer,
            citations=citations
        )

    # Lấy thông tin Hồ sơ sinh viên từ token
    profile = current_user.profile
    khoa_sinh_vien = profile.khoa_tuyen_sinh if profile else "ALL"
    target_khoa = payload.khoa_tuyen_sinh or khoa_sinh_vien

    conversation_id = payload.conversation_id
    chat_history = []

    # Kiểm tra conversation_id hợp lệ
    existing_conv = None
    if conversation_id and conversation_id.strip() and conversation_id != "string":
        existing_conv = db.query(models.Conversation).filter(
            models.Conversation.id == conversation_id,
            models.Conversation.user_id == current_user.id  # Kiểm tra đúng chủ sở hữu
        ).first()

    if existing_conv:
        chat_history = _load_recent_chat_history(db, conversation_id, limit=4)

    is_cached = get_cached_rag_response(clean_msg, target_khoa, chat_history) is not None
    enforce_chat_rate_limit(request, user_id=current_user.id, user_role=current_user.role, is_cache_hit=is_cached)

    # Tạo conversation mới gắn liền với user_id của sinh viên
    if not existing_conv:
        conversation_id = str(uuid.uuid4())
        conv = models.Conversation(
            id=conversation_id,
            user_id=current_user.id,
            title=clean_msg[:50],
            scope_type="GENERAL",
            topic=classify_academic_topic(clean_msg)
        )
        db.add(conv)
        db.commit()

    # Lưu câu hỏi USER
    user_msg = models.Message(
        conversation_id=conversation_id,
        sender_type="USER",
        content=clean_msg
    )
    db.add(user_msg)
    db.commit()

    # Chạy RAG Core với Khóa tuyển sinh & lịch sử hội thoại gần nhất
    answer, citations = generate_rag_response(
        query=clean_msg,
        khoa=target_khoa,
        db=db,
        chat_history=chat_history
    )

    # Lưu câu trả lời BOT (chỉ lưu khi có nội dung)
    if answer and answer.strip():
        bot_msg = models.Message(
            conversation_id=conversation_id,
            sender_type="BOT",
            content=answer,
            citations=citations
        )
        db.add(bot_msg)
        db.commit()

    return ChatMessageResponse(
        conversation_id=conversation_id,
        answer=answer,
        citations=citations
    )


# 2. API LẤY DANH SÁCH CUỘC TRÒ CHUYỆN (Chỉ lấy của Sinh viên đang đăng nhập)
@router.get("/conversations", response_model=List[ConversationResponse])
def get_conversations(
    limit: int = Query(default=20, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    conversations = (
        db.query(models.Conversation)
        .filter(models.Conversation.user_id == current_user.id)  # Lọc theo ID sinh viên
        .order_by(models.Conversation.created_at.desc())
        .limit(limit)
        .all()
    )
    return conversations


# 3. API LẤY CHI TIẾT TIN NHẮN CỦA 1 CUỘC TRÒ CHUYỆN
@router.get("/conversations/{conversation_id}/messages", response_model=List[MessageDetailResponse])
def get_conversation_messages(
    conversation_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    conv = db.query(models.Conversation).filter(
        models.Conversation.id == conversation_id,
        models.Conversation.user_id == current_user.id
    ).first()
    
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy cuộc trò chuyện hoặc bạn không có quyền truy cập."
        )

    messages = (
        db.query(models.Message)
        .filter(models.Message.conversation_id == conversation_id)
        .order_by(models.Message.id.asc())
        .all()
    )
    return messages


# 4. API XÓA CUỘC TRÒ CHUYỆN
@router.delete("/conversations/{conversation_id}")
def delete_conversation(
    conversation_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    conv = db.query(models.Conversation).filter(
        models.Conversation.id == conversation_id,
        models.Conversation.user_id == current_user.id
    ).first()
    
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy cuộc trò chuyện để xóa."
        )

    db.query(models.Message).filter(models.Message.conversation_id == conversation_id).delete()
    db.delete(conv)
    db.commit()

    return {"status": "success", "message": f"Đã xóa thành công cuộc trò chuyện {conversation_id}"}


# 5. API GỬI TIN NHẮN STREAMING (Server-Sent Events - Hỗ trợ cả Sinh viên & Khách)
@router.post("/send-message-stream")
def send_message_stream(
    payload: ChatMessageRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_optional_user)
):
    clean_msg = (payload.message or "").strip()
    if not clean_msg:
        raise HTTPException(status_code=400, detail="Nội dung câu hỏi không được để trống.")

    is_guest = current_user is None
    chat_history = []

    if is_guest:
        target_khoa = "ALL"
        conversation_id = None
        is_cached = get_cached_rag_response(clean_msg, target_khoa, None) is not None
        enforce_chat_rate_limit(request, user_id=None, user_role=None, is_cache_hit=is_cached)
    else:
        profile = current_user.profile
        khoa_sinh_vien = profile.khoa_tuyen_sinh if profile else "ALL"
        target_khoa = payload.khoa_tuyen_sinh or khoa_sinh_vien
        conversation_id = payload.conversation_id

        # 1. Kiểm tra hội thoại hiện có trước khi áp giới hạn tần suất (chưa ghi DB nếu bị chặn)
        existing_conv = None
        if conversation_id and conversation_id.strip() and conversation_id != "string":
            existing_conv = db.query(models.Conversation).filter(
                models.Conversation.id == conversation_id,
                models.Conversation.user_id == current_user.id
            ).first()

        if existing_conv:
            chat_history = _load_recent_chat_history(db, conversation_id, limit=4)

        is_cached = get_cached_rag_response(clean_msg, target_khoa, chat_history) is not None
        enforce_chat_rate_limit(request, user_id=current_user.id, user_role=current_user.role, is_cache_hit=is_cached)

        if not existing_conv:
            conversation_id = str(uuid.uuid4())
            conv = models.Conversation(
                id=conversation_id,
                user_id=current_user.id,
                title=clean_msg[:50],
                scope_type="GENERAL",
                topic=classify_academic_topic(clean_msg)
            )
            db.add(conv)
            db.commit()

        # 2. Lưu câu hỏi USER vào CSDL
        user_msg = models.Message(
            conversation_id=conversation_id,
            sender_type="USER",
            content=clean_msg
        )
        db.add(user_msg)
        db.commit()

    # 3. Định nghĩa Generator đóng gói chuẩn định dạng SSE
    def sse_event_generator():
        stream_db = SessionLocal()
        try:
            full_bot_answer = ""
            final_citations = []

            # Chỉ gửi conversation_id thật cho người dùng đã đăng nhập
            if not is_guest and conversation_id:
                init_payload = json.dumps({"type": "init", "conversation_id": conversation_id}, ensure_ascii=False)
                yield f"data: {init_payload}\n\n"

            # Lấy từng chunk từ Gemini Stream
            for item in generate_rag_response_stream(
                query=clean_msg,
                khoa=target_khoa,
                db=stream_db,
                chat_history=chat_history
            ):
                if item["type"] == "content":
                    full_bot_answer += item["text"]
                    chunk_payload = json.dumps({"type": "content", "text": item["text"]}, ensure_ascii=False)
                    yield f"data: {chunk_payload}\n\n"
                elif item["type"] == "citations":
                    final_citations = item["citations"]
                    citations_payload = json.dumps({"type": "citations", "citations": final_citations}, ensure_ascii=False)
                    yield f"data: {citations_payload}\n\n"

            # 4. Khi stream hoàn tất: Chỉ lưu lịch sử cho tài khoản đăng nhập & câu trả lời khác rỗng
            if not is_guest and conversation_id and full_bot_answer.strip():
                bot_msg = models.Message(
                    conversation_id=conversation_id,
                    sender_type="BOT",
                    content=full_bot_answer,
                    citations=final_citations
                )
                stream_db.add(bot_msg)
                stream_db.commit()
        except Exception as e:
            stream_db.rollback()
            print(f"[ERROR] SSE Stream: {e}")
            error_payload = json.dumps(
                {"type": "error", "message": "Hệ thống AI đang bận hoặc chạm giới hạn truy vấn. Vui lòng thử lại sau giây lát."},
                ensure_ascii=False
            )
            yield f"data: {error_payload}\n\n"
        finally:
            stream_db.close()

    return StreamingResponse(sse_event_generator(), media_type="text/event-stream")


PDF_STORAGE_DIR = os.path.realpath(
    os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(__file__)))), "data", "pdfs")
)


def _resolve_safe_pdf_path(file_path: Optional[str]) -> Optional[str]:
    if not file_path:
        return None
    candidate = file_path if os.path.isabs(file_path) else os.path.join(os.path.dirname(os.path.dirname(PDF_STORAGE_DIR)), file_path)
    resolved = os.path.realpath(candidate)
    try:
        if os.path.commonpath([PDF_STORAGE_DIR, resolved]) != PDF_STORAGE_DIR:
            return None
    except ValueError:
        return None
    return resolved


def _serve_published_pdf(ver: models.DocumentVersion):
    """Kiểm tra phiên bản hợp lệ, xác minh path containment và trả về file PDF dạng inline."""
    if not ver or ver.status != "PUBLISHED":
        raise HTTPException(status_code=404, detail="Không tìm thấy văn bản quy chế đang hiệu lực.")
    safe_path = _resolve_safe_pdf_path(ver.file_path)
    if not safe_path or not os.path.exists(safe_path):
        raise HTTPException(status_code=404, detail="Tệp PDF gốc không tồn tại trên máy chủ.")

    filename = os.path.basename(safe_path)
    return FileResponse(
        path=safe_path,
        media_type="application/pdf",
        filename=filename,
        content_disposition_type="inline",
    )


@router.get("/documents/by-decision/view")
def view_document_by_decision(
    decision_number: str,
    db: Session = Depends(get_db),
):
    """Mở file PDF theo số quyết định (dự phòng cho các tin nhắn cũ chưa lưu version_id)."""
    ver = (
        db.query(models.DocumentVersion)
        .filter(
            models.DocumentVersion.decision_number == decision_number,
            models.DocumentVersion.status == "PUBLISHED",
        )
        .order_by(models.DocumentVersion.id.desc())
        .first()
    )
    return _serve_published_pdf(ver)


@router.get("/documents/{version_id}/view")
def view_document_by_version(
    version_id: int,
    db: Session = Depends(get_db),
):
    """Mở trực tiếp file PDF của phiên bản văn bản để đối chiếu theo số trang (#page=X)."""
    ver = (
        db.query(models.DocumentVersion)
        .filter(models.DocumentVersion.id == version_id)
        .first()
    )
    return _serve_published_pdf(ver)
