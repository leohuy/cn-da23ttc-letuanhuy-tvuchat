import os
import re
import uuid
import time
import json
import threading
from datetime import datetime, timedelta
from collections import Counter, defaultdict
from typing import Optional
from fastapi import APIRouter, UploadFile, File, Form, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_current_user
from app.db import models
from app.services.pdf_parser import extract_and_chunk_pdf
from app.services.vector_store import vector_service
from app.services.gemini_service import invalidate_rag_cache
from app.services.topic_service import TOPIC_DEFINITIONS, classify_academic_topic

router = APIRouter()

_analytics_cache = {}
_ANALYTICS_CACHE_TTL = 25.0
_RESOLVED_GAPS_LOCK = threading.Lock()
_BACKEND_BASE_DIR = os.path.realpath(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))
)
RESOLVED_GAPS_PATH = os.path.join(_BACKEND_BASE_DIR, "data", "resolved_gaps.json")


def _read_resolved_gaps_store() -> dict:
    """Đọc danh sách câu hỏi đã đánh dấu xử lý từ tệp JSON cục bộ."""
    if not os.path.exists(RESOLVED_GAPS_PATH):
        return {}
    try:
        with open(RESOLVED_GAPS_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except Exception as exc:
        print(f"[WARN] Khong the doc {RESOLVED_GAPS_PATH}: {exc}")
        return {}


def _load_resolved_gaps() -> set:
    with _RESOLVED_GAPS_LOCK:
        return set(_read_resolved_gaps_store().keys())


def _save_resolved_gap(norm_q: str, raw_q: str, resolved_by: str) -> None:
    """Lưu câu hỏi đã xử lý xuống tệp JSON theo cơ chế atomic replace an toàn đa luồng."""
    with _RESOLVED_GAPS_LOCK:
        store = _read_resolved_gaps_store()
        if norm_q in store:
            return
        store[norm_q] = {
            "sample_question": raw_q,
            "resolved_by": resolved_by,
            "resolved_at": datetime.utcnow().isoformat()
        }
        os.makedirs(os.path.dirname(RESOLVED_GAPS_PATH), exist_ok=True)
        tmp_path = f"{RESOLVED_GAPS_PATH}.tmp"
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(store, f, ensure_ascii=False, indent=2)
        os.replace(tmp_path, RESOLVED_GAPS_PATH)


def invalidate_analytics_cache():
    """Xóa cache thống kê khi kho tri thức có thay đổi (upload/xóa văn bản)."""
    _analytics_cache.clear()


def verify_admin_role(current_user: models.User = Depends(get_current_user)):
    """Xác thực tài khoản có quyền Quản trị viên từ JWT Token."""
    if current_user.role != "ADMIN":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản của bạn chưa được cấp quyền Quản trị viên."
        )
    return current_user



MAX_PDF_UPLOAD_BYTES = 25 * 1024 * 1024  # 25 MB
PDF_STORAGE_DIR = os.path.realpath(
    os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(__file__)))), "data", "pdfs")
)


def _is_safe_pdf_path(path_str: Optional[str]) -> bool:
    if not path_str:
        return False
    resolved = os.path.realpath(path_str)
    try:
        return os.path.commonpath([PDF_STORAGE_DIR, resolved]) == PDF_STORAGE_DIR
    except ValueError:
        return False


@router.post("/upload-document")
def upload_document(
    code: str = Form(...),
    title: str = Form(...),
    category: str = Form(...),
    decision_number: str = Form(...),
    effective_date: str = Form(...),
    applies_to_khoa: str = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    admin_user: models.User = Depends(verify_admin_role)
):
    file_path = None
    doc_version_id = None
    vector_added = False
    try:
        code = (code or "").strip().upper()
        title = (title or "").strip()
        decision_number = (decision_number or "").strip()
        if not code or not title or not decision_number:
            raise HTTPException(
                status_code=400,
                detail="Vui lòng nhập đầy đủ Mã văn bản, Số hiệu Quyết định và Tên văn bản."
            )

        # Kiểm tra định dạng PDF qua tên tệp và chữ ký nhị phân %PDF-
        raw_filename = os.path.basename(file.filename or "")
        if not raw_filename.lower().endswith(".pdf"):
            raise HTTPException(
                status_code=400,
                detail="Tệp tải lên phải có định dạng .pdf hợp lệ."
            )

        header_bytes = file.file.read(5)
        file.file.seek(0)
        if header_bytes != b"%PDF-":
            raise HTTPException(
                status_code=400,
                detail="Tệp tải lên không đúng cấu trúc PDF chuẩn."
            )

        # 1. Làm sạch tên tệp chống Path Traversal, giới hạn 25MB và gắn mã UUID ngắn chống ghi đè
        os.makedirs(PDF_STORAGE_DIR, exist_ok=True)
        safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", raw_filename)
        file_path = os.path.join(PDF_STORAGE_DIR, f"{uuid.uuid4().hex[:8]}_{safe_name}")
        total_written = 0
        with open(file_path, "wb") as buffer:
            while True:
                chunk_bytes = file.file.read(1024 * 1024)
                if not chunk_bytes:
                    break
                total_written += len(chunk_bytes)
                if total_written > MAX_PDF_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail="Dung lượng tệp PDF vượt quá giới hạn tối đa 25MB."
                    )
                buffer.write(chunk_bytes)

        # 2. Ep kiểu Ngày tháng & Khoa áp dụng (đảm bảo luôn là mảng chuỗi chuẩn hóa)
        try:
            date_obj = datetime.strptime(effective_date, "%Y-%m-%d").date()
        except Exception:
            date_obj = datetime.now().date()

        try:
            parsed_khoa = json.loads(applies_to_khoa)
            if isinstance(parsed_khoa, list):
                khoa_list = [str(k).strip().upper() for k in parsed_khoa if str(k).strip()] or ["ALL"]
            else:
                khoa_list = ["ALL"]
        except Exception:
            khoa_list = ["ALL"]

        # 3. Tạo hoặc lấy Document (dùng flush để rollback sạch nếu bước sau lỗi)
        doc = db.query(models.Document).filter(models.Document.code == code).first()
        if not doc:
            doc = models.Document(code=code, title=title, category=category)
            db.add(doc)
            db.flush()

        # 4. Tạo DocumentVersion (lưu đường dẫn tương đối chuẩn data/pdfs/...)
        rel_file_path = f"data/pdfs/{os.path.basename(file_path)}"
        doc_version = models.DocumentVersion(
            document_id=doc.id,
            decision_number=decision_number,
            effective_date=date_obj,
            status="PUBLISHED",
            applies_to_khoa=khoa_list,
            file_path=rel_file_path,
            created_by=admin_user.id
        )
        db.add(doc_version)
        db.flush()
        doc_version_id = doc_version.id

        # 5. Extract PDF và Chunking
        raw_chunks = extract_and_chunk_pdf(file_path)
        if not raw_chunks:
            raise HTTPException(status_code=400, detail="Không thể trích xuất nội dung từ file PDF này.")

        # 6. Chuẩn bị nạp Vector
        chunks_for_vector = []
        for chunk in raw_chunks:
            chunks_for_vector.append({
                "content": chunk["content"],
                "page_number": chunk["page_number"],
                "version_id": doc_version.id,
                "applies_to_khoa": khoa_list,
                "status": "PUBLISHED"
            })

        # 7. Add Embeddings vào FAISS
        faiss_ids = vector_service.add_chunks(chunks_for_vector)
        vector_added = True

        # 8. Lưu Chunks vào Supabase
        db_chunks = []
        for idx, chunk in enumerate(raw_chunks):
            db_chunks.append(models.DocumentChunk(
                version_id=doc_version.id,
                chunk_index=idx,
                content=chunk["content"],
                page_number=chunk["page_number"],
                faiss_id=faiss_ids[idx]
            ))
        db.add_all(db_chunks)
        db.commit()
        invalidate_analytics_cache()
        invalidate_rag_cache()

        return {
            "status": "success",
            "message": "Upload và nạp dữ liệu tri thức thành công!",
            "version_id": doc_version.id,
            "total_chunks": len(db_chunks)
        }

    except HTTPException:
        db.rollback()
        if vector_added and doc_version_id is not None:
            vector_service.remove_version(doc_version_id)
        if file_path and os.path.exists(file_path):
            try:
                os.remove(file_path)
            except OSError:
                pass
        raise
    except Exception as e:
        db.rollback()
        if vector_added and doc_version_id is not None:
            vector_service.remove_version(doc_version_id)
        if file_path and os.path.exists(file_path):
            try:
                os.remove(file_path)
            except OSError:
                pass
        print(f"[ERROR] IN UPLOAD: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail="Không thể xử lý và nạp tệp PDF vào hệ thống. Vui lòng thử lại sau."
        )



# 2. API LẤY DANH SÁCH VĂN BẢN QUY CHẾ HIỆN CÓ
@router.get("/documents")
def list_documents(
    db: Session = Depends(get_db),
    admin_user: models.User = Depends(verify_admin_role)
):
    records = (
        db.query(models.DocumentVersion, models.Document)
        .join(models.Document, models.DocumentVersion.document_id == models.Document.id)
        .order_by(models.DocumentVersion.id.desc())
        .all()
    )

    chunk_counts_rows = (
        db.query(models.DocumentChunk.version_id, func.count(models.DocumentChunk.id))
        .group_by(models.DocumentChunk.version_id)
        .all()
    )
    chunk_counts_map = {ver_id: cnt for ver_id, cnt in chunk_counts_rows}

    result = []
    for ver, doc in records:
        chunk_count = chunk_counts_map.get(ver.id, 0)

        result.append({
            "version_id": ver.id,
            "code": doc.code,
            "title": doc.title,
            "category": doc.category,
            "decision_number": ver.decision_number,
            "effective_date": str(ver.effective_date),
            "applies_to_khoa": ver.applies_to_khoa or ["ALL"],
            "status": ver.status,
            "chunk_count": chunk_count
        })
    return result


class DocumentStatusUpdate(BaseModel):
    status: str


# 2.4. API CHUYỂN TRẠNG THÁI HIỆU LỰC VĂN BẢN (PUBLISHED <-> DEPRECATED)
@router.patch("/documents/{version_id}/status")
def update_document_status(
    version_id: int,
    payload: DocumentStatusUpdate,
    db: Session = Depends(get_db),
    admin_user: models.User = Depends(verify_admin_role)
):
    new_status = (payload.status or "").strip().upper()
    if new_status not in ("PUBLISHED", "DEPRECATED"):
        raise HTTPException(status_code=400, detail="Trạng thái chỉ chấp nhận PUBLISHED hoặc DEPRECATED.")

    ver = db.query(models.DocumentVersion).filter(models.DocumentVersion.id == version_id).first()
    if not ver:
        raise HTTPException(status_code=404, detail="Không tìm thấy phiên bản văn bản.")

    ver.status = new_status
    db.commit()

    updated_vectors = vector_service.update_version_status(version_id, new_status)
    invalidate_analytics_cache()
    invalidate_rag_cache()

    status_label = "Đang hiệu lực" if new_status == "PUBLISHED" else "Hết hiệu lực"
    return {
        "message": f"Đã chuyển văn bản {ver.decision_number} sang trạng thái {status_label}.",
        "version_id": version_id,
        "decision_number": ver.decision_number,
        "status": new_status,
        "updated_vectors": updated_vectors,
    }


# 2.5. API XÓA VĂN BẢN QUY CHẾ (Xử lý đủ ràng buộc FK + FAISS + file vật lý)
@router.delete("/documents/{version_id}")
def delete_document(
    version_id: int,
    db: Session = Depends(get_db),
    admin_user: models.User = Depends(verify_admin_role)
):
    try:
        ver = db.query(models.DocumentVersion).filter(models.DocumentVersion.id == version_id).first()
        if not ver:
            raise HTTPException(status_code=404, detail="Không tìm thấy phiên bản văn bản cần xóa.")

        decision_number = ver.decision_number
        document_id = ver.document_id
        file_path = ver.file_path

        # 1. Gỡ ràng buộc khóa ngoại tự tham chiếu replaces_version_id nếu có phiên bản khác trỏ tới
        db.query(models.DocumentVersion).filter(
            models.DocumentVersion.replaces_version_id == version_id
        ).update({"replaces_version_id": None}, synchronize_session=False)

        # 2. Xóa các chunks con trong document_chunks và xóa phiên bản văn bản
        db.query(models.DocumentChunk).filter(
            models.DocumentChunk.version_id == version_id
        ).delete(synchronize_session=False)
        db.delete(ver)
        db.flush()

        # 3. Nếu văn bản cha (documents) không còn phiên bản nào khác thì xóa luôn để tránh dữ liệu mồ côi
        remaining_versions = db.query(models.DocumentVersion).filter(
            models.DocumentVersion.document_id == document_id
        ).count()
        if remaining_versions == 0:
            doc = db.query(models.Document).filter(models.Document.id == document_id).first()
            if doc:
                db.delete(doc)

        db.commit()

        # 4. Đồng bộ xóa vector khỏi FAISS Index & metadata.pkl
        removed_vectors = vector_service.remove_version(version_id)
        invalidate_analytics_cache()
        invalidate_rag_cache()

        # 5. Xóa file PDF vật lý trên đĩa (kiểm tra path containment trong data/pdfs)
        if file_path:
            candidate_path = file_path if os.path.isabs(file_path) else os.path.join(os.path.dirname(os.path.dirname(PDF_STORAGE_DIR)), file_path)
            if _is_safe_pdf_path(candidate_path) and os.path.exists(candidate_path):
                still_used = db.query(models.DocumentVersion).filter(
                    models.DocumentVersion.file_path == file_path
                ).count()
                if still_used == 0:
                    try:
                        os.remove(candidate_path)
                    except OSError as file_err:
                        print(f"[WARN] Khong the xoa file PDF {candidate_path}: {file_err}")

        return {
            "message": f"Đã xóa văn bản {decision_number} khỏi hệ thống.",
            "version_id": version_id,
            "decision_number": decision_number,
            "removed_vectors": removed_vectors
        }
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        print(f"[ERROR] delete_document: {e}")
        raise HTTPException(status_code=500, detail="Không thể xóa văn bản lúc này. Vui lòng thử lại sau.")


# 3. API XEM CHI TIẾT CÁC CHUNK VÀ FAISS_ID CỦA VĂN BẢN
@router.get("/documents/{version_id}/chunks")
def get_document_chunks(
    version_id: int,
    limit: int = Query(default=60, ge=1, le=500),
    db: Session = Depends(get_db),
    admin_user: models.User = Depends(verify_admin_role)
):
    try:
        ver = db.query(models.DocumentVersion).filter(models.DocumentVersion.id == version_id).first()
        if not ver:
            raise HTTPException(status_code=404, detail="Không tìm thấy phiên bản văn bản.")

        chunks = (
            db.query(models.DocumentChunk)
            .filter(models.DocumentChunk.version_id == version_id)
            .order_by(models.DocumentChunk.chunk_index.asc())
            .limit(limit)
            .all()
        )

        return {
            "decision_number": ver.decision_number,
            "chunks": [
                {
                    "chunk_index": c.chunk_index,
                    "page_number": c.page_number,
                    "content": c.content,
                    "faiss_id": c.faiss_id
                }
                for c in chunks
            ]
        }
    except HTTPException:
        raise
    except Exception as e:
        print(f"[ERROR] get_document_chunks: {e}")
        raise HTTPException(status_code=500, detail="Không thể tải danh sách đoạn văn bản. Vui lòng thử lại sau.")


# 4. API THỐNG KÊ CHỦ ĐỀ & CÂU HỎI PHỔ BIẾN TỪ DỮ LIỆU CHAT THẬT
@router.get("/analytics/topics")
def get_topic_analytics(
    cohort: str = "ALL",
    period: str = "30d",
    db: Session = Depends(get_db),
    admin_user: models.User = Depends(verify_admin_role)
):
    try:
        cache_key = (cohort.upper(), period)
        cached = _analytics_cache.get(cache_key)
        if cached and (time.time() - cached[0]) < _ANALYTICS_CACHE_TTL:
            return cached[1]

        # Chỉ SELECT đúng các cột cần thiết để giảm dung lượng truyền tải từ Supabase
        query = (
            db.query(
                models.Message.content,
                models.Conversation.user_id,
                models.Conversation.topic,
                models.StudentProfile.khoa_tuyen_sinh,
            )
            .join(models.Conversation, models.Message.conversation_id == models.Conversation.id)
            .outerjoin(models.StudentProfile, models.Conversation.user_id == models.StudentProfile.user_id)
            .filter(models.Message.sender_type == "USER")
        )

        # Lọc theo khoảng thời gian nếu bảng messages có cột created_at
        if hasattr(models.Message, "created_at") and period in ("7d", "30d"):
            days = 7 if period == "7d" else 30
            cutoff = datetime.utcnow() - timedelta(days=days)
            query = query.filter(models.Message.created_at >= cutoff)

        records = query.all()

        # Thống kê phân bổ theo Khóa (tính trên toàn bộ dữ liệu để vẽ biểu đồ tròn)
        cohort_counter = Counter()
        filtered_records = []

        for msg_content, conv_user_id, conv_topic, raw_khoa in records:
            sv_khoa = (raw_khoa if raw_khoa else "K23").upper()
            cohort_counter[sv_khoa] += 1

            if cohort == "ALL" or sv_khoa == cohort.upper():
                filtered_records.append((msg_content, conv_user_id, conv_topic, sv_khoa))

        total_queries = len(filtered_records)
        active_students = len({u_id for _, u_id, _, _ in filtered_records if u_id})

        # Tính tỷ lệ câu trả lời của Bot có kèm trích dẫn nguồn (chỉ lấy cột citations, không kéo content)
        bot_citations_rows = (
            db.query(models.Message.citations)
            .filter(models.Message.sender_type == "BOT")
            .all()
        )
        total_bot_msgs = len(bot_citations_rows)
        cited_count = sum(1 for (cits,) in bot_citations_rows if cits and len(cits) > 0)
        citation_rate = round((cited_count / total_bot_msgs) * 100, 1) if total_bot_msgs else 100.0
        uncited_count = max(0, total_bot_msgs - cited_count)

        # Gom nhóm câu hỏi theo 5 chủ đề
        topic_counts = Counter()
        topic_questions_map = defaultdict(lambda: defaultdict(lambda: {"count": 0, "cohorts": Counter(), "sample": ""}))

        for msg_content, _, conv_topic, sv_khoa in filtered_records:
            topic_code = conv_topic if (conv_topic and conv_topic in TOPIC_DEFINITIONS) else classify_academic_topic(msg_content)
            topic_counts[topic_code] += 1

            norm_q = " ".join(msg_content.strip().split()).lower()
            entry = topic_questions_map[topic_code][norm_q]
            entry["count"] += 1
            entry["cohorts"][sv_khoa] += 1
            if not entry["sample"]:
                entry["sample"] = msg_content.strip()

        # Đóng gói danh sách chủ đề sắp xếp từ cao xuống thấp
        topics_output = []
        for code, meta in TOPIC_DEFINITIONS.items():
            cnt = topic_counts[code]
            pct = round((cnt / total_queries) * 100, 1) if total_queries > 0 else 0.0

            # Sắp xếp tất cả câu hỏi trong chủ đề này theo số lượt giảm dần
            sorted_qs = sorted(
                topic_questions_map[code].values(),
                key=lambda x: x["count"],
                reverse=True
            )

            questions_list = []
            for q_item in sorted_qs:
                main_cohort = q_item["cohorts"].most_common(1)[0][0] if q_item["cohorts"] else "K23"
                action_label = "Hỏi nhiều" if q_item["count"] >= 10 else "Bình thường"
                questions_list.append({
                    "text": q_item["sample"],
                    "count": q_item["count"],
                    "cohort": main_cohort,
                    "action": action_label
                })

            topics_output.append({
                "id": meta["id"],
                "name": meta["name"],
                "shortName": meta["shortName"],
                "count": cnt,
                "percent": pct,
                "color": meta["color"],
                "questions": questions_list
            })

        topics_output.sort(key=lambda x: x["count"], reverse=True)

        # Xác định Khóa hỏi nhiều nhất
        if cohort_counter:
            top_cohort_name, top_cohort_cnt = cohort_counter.most_common(1)[0]
            total_all_cohorts = sum(cohort_counter.values())
            top_cohort_pct = round((top_cohort_cnt / total_all_cohorts) * 100, 1)
        else:
            top_cohort_name, top_cohort_pct = "K23", 0.0

        # Dữ liệu cho biểu đồ tròn Khóa tuyển sinh (dự phòng)
        standard_cohorts = ["K23", "K24", "K22", "K21", "K25"]
        cohort_labels = [f"Khóa {k}" for k in standard_cohorts]
        cohort_values = [cohort_counter.get(k, 0) for k in standard_cohorts]

        # Tìm các câu hỏi chưa tìm thấy căn cứ quy chế (Lỗ hổng tri thức - Knowledge Gaps)
        # Chỉ SELECT đúng các cột cần dùng và áp dụng cùng bộ lọc thời gian + khóa
        gaps_query = (
            db.query(
                models.Message.id,
                models.Message.content,
                models.Message.created_at,
                models.Conversation.id,
                models.Conversation.topic,
                models.StudentProfile.khoa_tuyen_sinh,
            )
            .join(models.Conversation, models.Message.conversation_id == models.Conversation.id)
            .outerjoin(models.StudentProfile, models.Conversation.user_id == models.StudentProfile.user_id)
            .filter(models.Message.sender_type == "USER")
        )
        if hasattr(models.Message, "created_at") and period in ("7d", "30d"):
            gap_days = 7 if period == "7d" else 30
            gap_cutoff = datetime.utcnow() - timedelta(days=gap_days)
            gaps_query = gaps_query.filter(models.Message.created_at >= gap_cutoff)

        all_user_msgs = gaps_query.order_by(models.Message.id.desc()).limit(150).all()
        target_cohort = cohort.upper()
        if target_cohort != "ALL":
            all_user_msgs = [
                row for row in all_user_msgs
                if (row[5].upper() if row[5] else "K23") == target_cohort
            ]

        # Tải 1 lần toàn bộ phản hồi BOT thuộc các conversation trên để tránh N+1 query
        conv_ids = list({conv_id for _, _, _, conv_id, _, _ in all_user_msgs})
        bot_replies_map = defaultdict(list)
        if conv_ids:
            bot_rows = (
                db.query(
                    models.Message.id,
                    models.Message.conversation_id,
                    models.Message.citations,
                    models.Message.content,
                )
                .filter(
                    models.Message.conversation_id.in_(conv_ids),
                    models.Message.sender_type == "BOT",
                )
                .order_by(models.Message.id.asc())
                .all()
            )
            for b_id, b_conv_id, b_citations, b_content in bot_rows:
                bot_replies_map[b_conv_id].append((b_id, b_citations, b_content))

        resolved_questions = _load_resolved_gaps()
        answered_recently = set()

        knowledge_gaps_map = {}
        for u_id, u_content, u_created_at, conv_id, conv_topic, raw_khoa in all_user_msgs:
            norm_q = " ".join(u_content.strip().split()).lower()
            if not norm_q or norm_q in resolved_questions or norm_q in answered_recently:
                continue

            bot_reply = next(
                (b for b in bot_replies_map.get(conv_id, []) if b[0] > u_id),
                None,
            )

            # Kiểm tra nếu BOT chưa giải đáp có trích dẫn hoặc báo chưa có dữ liệu
            if not bot_reply:
                is_gap = True
            else:
                _, b_citations, b_content = bot_reply
                is_gap = bool(
                    not b_citations or
                    len(b_citations) == 0 or
                    "chưa có dữ liệu" in (b_content or "").lower()
                )

            # Nếu lượt hỏi mới hơn của câu hỏi này đã được trả lời kèm trích dẫn -> tự động ẩn các lượt thiếu cũ
            if not is_gap:
                answered_recently.add(norm_q)
                continue

            sv_khoa = raw_khoa.upper() if raw_khoa else "K23"

            if norm_q in knowledge_gaps_map:
                knowledge_gaps_map[norm_q]["count"] += 1
                continue

            topic_code = conv_topic if (conv_topic and conv_topic in TOPIC_DEFINITIONS) else classify_academic_topic(u_content)
            topic_meta = TOPIC_DEFINITIONS.get(topic_code, TOPIC_DEFINITIONS["DANG_KY_HOC_PHAN"])

            if topic_code == "HOC_PHI_HOC_BONG":
                action_hint = "Cần nạp QĐ Học phí / Miễn giảm"
            elif topic_code == "XET_TOT_NGHIEP":
                action_hint = "Cần nạp Chuẩn đầu ra mới"
            elif topic_code == "DIEM_CANH_BAO":
                action_hint = "Cần nạp QĐ Cảnh báo học vụ"
            elif topic_code == "BAO_LUU_CHUYEN_NGANH":
                action_hint = "Cần nạp Quy định bảo lưu"
            else:
                action_hint = "Cần nạp thêm PDF quy chế"

            knowledge_gaps_map[norm_q] = {
                "id": u_id,
                "question": u_content.strip(),
                "cohort": sv_khoa,
                "count": 1,
                "created_at": u_created_at.strftime("%H:%M %d/%m") if u_created_at else "",
                "topic_name": topic_meta["shortName"],
                "topic_color": topic_meta["color"],
                "action_hint": action_hint
            }

        # Thống kê kho văn bản quy chế và chunks vector
        total_docs = db.query(models.Document).count()
        total_chunks = db.query(models.DocumentChunk).count()
        if vector_service and vector_service.index:
            total_chunks = max(total_chunks, vector_service.index.ntotal)

        # Lấy tối đa 6 lỗ hổng duy nhất, ưu tiên câu hỏi được hỏi nhiều nhất
        knowledge_gaps = sorted(
            knowledge_gaps_map.values(),
            key=lambda x: x["count"],
            reverse=True
        )[:6]

        response_payload = {
            "kpis": {
                "total_queries": total_queries,
                "active_students": active_students,
                "total_docs": total_docs,
                "total_chunks": total_chunks,
                "knowledge_gaps_count": len(knowledge_gaps_map),
                "ai_response_time": "1.2s",
                "ai_status": "Hoạt động ổn định",
                "top_topic_name": topics_output[0]["shortName"] if (topics_output and topics_output[0]["count"] > 0) else "Chưa có dữ liệu",
                "top_topic_count": topics_output[0]["count"] if topics_output else 0,
                "top_topic_percent": topics_output[0]["percent"] if topics_output else 0,
                "top_cohort": f"Khóa {top_cohort_name}",
                "top_cohort_percent": top_cohort_pct,
                "citation_rate": citation_rate,
                "uncited_count": uncited_count
            },
            "topics": topics_output,
            "cohorts": {
                "labels": cohort_labels,
                "values": cohort_values
            },
            "knowledge_gaps": knowledge_gaps
        }
        _analytics_cache[cache_key] = (time.time(), response_payload)
        return response_payload
    except Exception as e:
        print(f"[ERROR] get_topic_analytics: {e}")
        raise HTTPException(status_code=500, detail="Không thể tổng hợp dữ liệu thống kê lúc này. Vui lòng thử lại sau.")


class ResolveKnowledgeGapRequest(BaseModel):
    question: str


# 4.5. API ĐÁNH DẤU CÂU HỎI THIẾU TÀI LIỆU LÀ ĐÃ XỬ LÝ
@router.post("/analytics/knowledge-gaps/resolve")
def resolve_knowledge_gap(
    payload: ResolveKnowledgeGapRequest,
    admin_user: models.User = Depends(verify_admin_role)
):
    raw_q = (payload.question or "").strip()
    norm_q = " ".join(raw_q.split()).lower()
    if not norm_q:
        raise HTTPException(status_code=400, detail="Nội dung câu hỏi không hợp lệ.")

    _save_resolved_gap(norm_q, raw_q, admin_user.id)

    invalidate_analytics_cache()
    return {
        "message": "Đã đánh dấu câu hỏi là đã xử lý.",
        "normalized_question": norm_q,
    }


class UserStatusUpdate(BaseModel):
    is_active: bool


class UserRoleUpdate(BaseModel):
    role: str


# 5. API QUẢN LÝ NGƯỜI DÙNG (DANH SÁCH, KHÓA/MỞ KHÓA, ĐỔI VAI TRÒ)
@router.get("/users")
def list_users(
    db: Session = Depends(get_db),
    admin_user: models.User = Depends(verify_admin_role)
):
    rows = (
        db.query(models.User, models.StudentProfile)
        .outerjoin(models.StudentProfile, models.User.id == models.StudentProfile.user_id)
        .order_by(models.User.created_at.desc())
        .all()
    )

    result = []
    for user, profile in rows:
        result.append({
            "user_id": user.id,
            "email": user.email,
            "role": user.role,
            "is_active": bool(user.is_active),
            "created_at": user.created_at.strftime("%Y-%m-%d") if user.created_at else "",
            "full_name": profile.full_name if (profile and profile.full_name) else user.email.split("@")[0],
            "mssv": (profile.mssv or "") if profile else "",
            "khoa_tuyen_sinh": (profile.khoa_tuyen_sinh or "ALL") if profile else "ALL",
            "nganh_hoc": (profile.nganh_hoc or "") if profile else "",
        })
    return result


@router.patch("/users/{user_id}/status")
def update_user_status(
    user_id: str,
    payload: UserStatusUpdate,
    db: Session = Depends(get_db),
    admin_user: models.User = Depends(verify_admin_role)
):
    if user_id == admin_user.id and not payload.is_active:
        raise HTTPException(
            status_code=400,
            detail="Bạn không thể tự khóa tài khoản quản trị đang đăng nhập."
        )

    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Không tìm thấy người dùng.")

    user.is_active = bool(payload.is_active)
    db.commit()

    label = "Kích hoạt" if user.is_active else "Khóa"
    return {
        "message": f"Đã {label.lower()} tài khoản {user.email}.",
        "user_id": user.id,
        "is_active": user.is_active,
    }


@router.patch("/users/{user_id}/role")
def update_user_role(
    user_id: str,
    payload: UserRoleUpdate,
    db: Session = Depends(get_db),
    admin_user: models.User = Depends(verify_admin_role)
):
    new_role = (payload.role or "").strip().upper()
    if new_role not in ("STUDENT", "LECTURER", "ADMIN"):
        raise HTTPException(status_code=400, detail="Vai trò chỉ chấp nhận STUDENT, LECTURER hoặc ADMIN.")

    if user_id == admin_user.id and new_role != "ADMIN":
        raise HTTPException(
            status_code=400,
            detail="Bạn không thể tự hạ quyền tài khoản quản trị đang đăng nhập."
        )

    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Không tìm thấy người dùng.")

    user.role = new_role
    db.commit()

    role_names = {"STUDENT": "Sinh viên", "LECTURER": "Giảng viên", "ADMIN": "Quản trị viên"}
    return {
        "message": f"Đã cập nhật vai trò {user.email} thành {role_names.get(new_role, new_role)}.",
        "user_id": user.id,
        "role": user.role,
    }