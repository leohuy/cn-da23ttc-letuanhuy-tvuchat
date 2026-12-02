import os
import shutil
import json
from datetime import datetime, timedelta
from collections import Counter, defaultdict
from fastapi import APIRouter, UploadFile, File, Form, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_current_user
from app.db import models
from app.services.pdf_parser import extract_and_chunk_pdf
from app.services.vector_store import vector_service
from app.services.topic_service import TOPIC_DEFINITIONS, classify_academic_topic

router = APIRouter()


def verify_admin_role(current_user: models.User = Depends(get_current_user)):
    """Xác thực tài khoản có quyền Quản trị viên từ JWT Token."""
    if current_user.role != "ADMIN":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản của bạn chưa được cấp quyền Quản trị viên."
        )
    return current_user



@router.post("/upload-document")
async def upload_document(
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
    try:
        # 1. Lưu file PDF
        os.makedirs("data/pdfs", exist_ok=True)
        file_path = f"data/pdfs/{file.filename}"
        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

        # 2. Ep kiểu Ngày tháng & Khoa áp dụng
        try:
            date_obj = datetime.strptime(effective_date, "%Y-%m-%d").date()
        except Exception:
            date_obj = datetime.now().date()

        try:
            khoa_list = json.loads(applies_to_khoa)
        except Exception:
            khoa_list = ["ALL"]

        # 3. Tạo hoặc lấy Document
        doc = db.query(models.Document).filter(models.Document.code == code).first()
        if not doc:
            doc = models.Document(code=code, title=title, category=category)
            db.add(doc)
            db.commit()
            db.refresh(doc)

        # 4. Tạo DocumentVersion
        doc_version = models.DocumentVersion(
            document_id=doc.id,
            decision_number=decision_number,
            effective_date=date_obj,
            status="PUBLISHED",
            applies_to_khoa=khoa_list,
            file_path=file_path
        )
        db.add(doc_version)
        db.commit()
        db.refresh(doc_version)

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

        return {
            "status": "success",
            "message": "Upload và nạp dữ liệu tri thức thành công!",
            "version_id": doc_version.id,
            "total_chunks": len(db_chunks)
        }

    except Exception as e:
        db.rollback()
        print(f"[ERROR] IN UPLOAD: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail=f"Lỗi xử lý hệ thống: {str(e)}"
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

    result = []
    for ver, doc in records:
        chunk_count = db.query(models.DocumentChunk).filter(
            models.DocumentChunk.version_id == ver.id
        ).count()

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


# 3. API XEM CHI TIẾT CÁC CHUNK VÀ FAISS_ID CỦA VĂN BẢN
@router.get("/documents/{version_id}/chunks")
def get_document_chunks(
    version_id: int,
    limit: int = 60,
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
        raise HTTPException(status_code=500, detail=f"Lỗi khi đọc chunks: {str(e)}")


# 4. API THỐNG KÊ CHỦ ĐỀ & CÂU HỎI PHỔ BIẾN TỪ DỮ LIỆU CHAT THẬT
@router.get("/analytics/topics")
def get_topic_analytics(
    cohort: str = "ALL",
    period: str = "30d",
    db: Session = Depends(get_db),
    admin_user: models.User = Depends(verify_admin_role)
):
    try:
        # Truy vấn tất cả tin nhắn của Sinh viên kèm thông tin Hội thoại & Hồ sơ khóa học
        query = (
            db.query(models.Message, models.Conversation, models.StudentProfile)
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

        for msg, conv, profile in records:
            sv_khoa = (profile.khoa_tuyen_sinh if profile and profile.khoa_tuyen_sinh else "K23").upper()
            cohort_counter[sv_khoa] += 1

            if cohort == "ALL" or sv_khoa == cohort.upper():
                filtered_records.append((msg, conv, sv_khoa))

        total_queries = len(filtered_records)
        active_students = len({conv.user_id for _, conv, _ in filtered_records if conv.user_id})

        # Tính tỷ lệ câu trả lời của Bot có kèm trích dẫn nguồn (citations)
        bot_msgs = db.query(models.Message).filter(models.Message.sender_type == "BOT").all()
        cited_count = sum(1 for b in bot_msgs if b.citations and len(b.citations) > 0)
        citation_rate = round((cited_count / len(bot_msgs)) * 100, 1) if bot_msgs else 100.0
        uncited_count = max(0, len(bot_msgs) - cited_count)

        # Gom nhóm câu hỏi theo 5 chủ đề
        topic_counts = Counter()
        topic_questions_map = defaultdict(lambda: defaultdict(lambda: {"count": 0, "cohorts": Counter(), "sample": ""}))

        for msg, conv, sv_khoa in filtered_records:
            topic_code = conv.topic if (conv.topic and conv.topic in TOPIC_DEFINITIONS) else classify_academic_topic(msg.content)
            topic_counts[topic_code] += 1

            norm_q = " ".join(msg.content.strip().split()).lower()
            entry = topic_questions_map[topic_code][norm_q]
            entry["count"] += 1
            entry["cohorts"][sv_khoa] += 1
            if not entry["sample"]:
                entry["sample"] = msg.content.strip()

        # Đóng gói danh sách chủ đề sắp xếp từ cao xuống thấp
        topics_output = []
        for code, meta in TOPIC_DEFINITIONS.items():
            cnt = topic_counts[code]
            pct = round((cnt / total_queries) * 100, 1) if total_queries > 0 else 0.0

            # Lấy top 5 câu hỏi lặp lại nhiều nhất trong chủ đề này
            sorted_qs = sorted(
                topic_questions_map[code].values(),
                key=lambda x: x["count"],
                reverse=True
            )[:5]

            questions_list = []
            for q_item in sorted_qs:
                main_cohort = q_item["cohorts"].most_common(1)[0][0] if q_item["cohorts"] else "K23"
                action_label = "Ghim thông báo" if q_item["count"] >= 3 else "Đã đủ quy chế"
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
        # Tự động gộp các câu hỏi trùng nhau (deduplicate)
        all_user_msgs = (
            db.query(models.Message, models.Conversation, models.StudentProfile)
            .join(models.Conversation, models.Message.conversation_id == models.Conversation.id)
            .outerjoin(models.StudentProfile, models.Conversation.user_id == models.StudentProfile.user_id)
            .filter(models.Message.sender_type == "USER")
            .order_by(models.Message.id.desc())
            .limit(60)
            .all()
        )

        knowledge_gaps_map = {}
        for u_msg, conv, profile in all_user_msgs:
            bot_reply = db.query(models.Message).filter(
                models.Message.conversation_id == conv.id,
                models.Message.sender_type == "BOT",
                models.Message.id > u_msg.id
            ).first()

            # Kiểm tra nếu BOT chưa giải đáp có trích dẫn hoặc báo chưa có dữ liệu
            is_gap = bool(
                not bot_reply or
                not bot_reply.citations or
                len(bot_reply.citations) == 0 or
                "chưa có dữ liệu" in (bot_reply.content or "").lower()
            )

            if is_gap:
                norm_q = " ".join(u_msg.content.strip().split()).lower()
                sv_khoa = profile.khoa_tuyen_sinh.upper() if (profile and profile.khoa_tuyen_sinh) else "K23"

                if norm_q in knowledge_gaps_map:
                    knowledge_gaps_map[norm_q]["count"] += 1
                    continue

                topic_code = conv.topic if (conv.topic and conv.topic in TOPIC_DEFINITIONS) else classify_academic_topic(u_msg.content)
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
                    "id": u_msg.id,
                    "question": u_msg.content.strip(),
                    "cohort": sv_khoa,
                    "count": 1,
                    "created_at": u_msg.created_at.strftime("%H:%M %d/%m") if u_msg.created_at else "",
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

        return {
            "kpis": {
                "total_queries": total_queries,
                "active_students": active_students,
                "total_docs": total_docs,
                "total_chunks": total_chunks,
                "knowledge_gaps_count": len(knowledge_gaps_map),
                "ai_response_time": "1.2s",
                "ai_status": "Hoạt động ổn định",
                "top_topic_name": topics_output[0]["shortName"] if topics_output else "Chưa có dữ liệu",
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
    except Exception as e:
        print(f"[ERROR] get_topic_analytics: {e}")
        raise HTTPException(status_code=500, detail=f"Lỗi khi thống kê chủ đề: {str(e)}")