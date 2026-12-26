import re
from typing import List, Dict, Any, Tuple, Optional
import google.generativeai as genai
from sqlalchemy.orm import Session

from app.core.config import settings
from app.services.vector_store import vector_service
from app.db import models

genai.configure(api_key=settings.GEMINI_API_KEY)

# Sử dụng model Gemini thế hệ ổn định của Google
GEMINI_TEXT_MODEL = "gemini-3.5-flash-lite"

SYSTEM_PROMPT_TEMPLATE = """
Bạn là Trợ lý Học vụ AI thông minh của Đại học Trà Vinh (TVU). 
Nhiệm vụ của bạn là giải đáp thắc mắc của sinh viên dựa TRỰC TIẾP trên các đoạn Văn bản Quy chế được cung cấp dưới đây.

DỮ LIỆU QUY CHẾ THAM KHẢO:
{context}

YÊU CẦU TRẢ LỜI:
1. Chỉ dựa vào dữ liệu quy chế trên để trả lời. Không tự suy đoán nếu quy chế không đề cập.
2. Trả lời rõ ràng, mạch lạc, đúng trọng tâm bằng tiếng Việt.
3. Chỉ khi dữ liệu quy chế hoàn toàn không chứa thông tin liên quan để trả lời, mới thông báo ngắn gọn là chưa có thông tin trong quy chế và hướng dẫn sinh viên liên hệ Ban Đào tạo TVU.
4. Nếu đã trả lời được toàn bộ hoặc một phần từ dữ liệu quy chế, chỉ trình bày thông tin có trong văn bản và không tự ý thêm câu mời liên hệ Ban Đào tạo ở cuối.
5. Khi sinh viên hỏi về tình trạng hiệu lực, ngày hiệu lực, hoặc khóa áp dụng của văn bản, hãy trả lời trực tiếp, rõ ràng dựa trên mục THÔNG TIN HIỆU LỰC VĂN BẢN TỪ HỆ THỐNG hoặc thông tin trong nhãn [Nguồn: ...].
6. Không sử dụng cú pháp LaTeX (như $, $$, \\text{{}}, \\times, \\frac, \\%). Khi trình bày công thức tính toán, hãy viết bằng văn bản tiếng Việt thuần dễ đọc và ký hiệu Unicode như ×, ÷, %, ≥, ≤, ≈.
"""

VALIDITY_KEYWORDS = (
    "hiệu lực",
    "hết hạn",
    "còn dùng",
    "áp dụng",
    "ban hành",
    "thay thế",
    "phiên bản",
    "văn bản",
    "quyết định",
    "số hiệu",
    "tài liệu",
    "nguồn",
    "trích dẫn",
)


def _format_version_status(status: Optional[str]) -> str:
    status_norm = (status or "").strip().upper()
    if status_norm in ("PUBLISHED", "ACTIVE"):
        return "Đang có hiệu lực"
    if status_norm == "DEPRECATED":
        return "Đã hết hiệu lực"
    if status_norm == "DRAFT":
        return "Bản nháp (chưa ban hành)"
    return status or "Không xác định"


def _format_khoa_list(applies_to_khoa: Any) -> str:
    if isinstance(applies_to_khoa, list):
        items = [str(x).strip() for x in applies_to_khoa if str(x).strip()]
        return ", ".join(items) if items else "ALL"
    return str(applies_to_khoa or "ALL")


def _extract_doc_lookup_tokens(query: str) -> List[str]:
    """Trích xuất số hiệu hoặc mã văn bản rõ ràng (chỉ bắt số khi đi kèm ngữ cảnh văn bản/quyết định)."""
    if not query:
        return []

    code_tokens = re.findall(
        r"\b(?=[A-Za-z0-9_/-]*[A-Za-zĐđ])[A-Za-z0-9]+[-_/][A-Za-z0-9Đđ/-]+\b",
        query,
    )
    # Chỉ bắt số 3-5 chữ số khi đứng sau từ khóa chỉ định số hiệu văn bản (tránh bắt nhầm 120 tín chỉ, 100%, ...)
    num_tokens = re.findall(
        r"(?:văn\s+bản|quyết\s+định|qđ|thông\s+báo|tb|quy\s+định|công\s+văn|tài\s+liệu|số\s+hiệu|số)\s*(?:số\s*)?(\d{3,5})\b",
        query,
        flags=re.IGNORECASE,
    )

    tokens: List[str] = []
    seen = set()
    for raw in code_tokens + num_tokens:
        tok = raw.strip()
        if len(tok) < 3:
            continue
        if tok.isdigit() and 2015 <= int(tok) <= 2035:
            continue
        key = tok.lower()
        if key not in seen:
            seen.add(key)
            tokens.append(tok)
    return tokens


def retrieve_context(query: str, khoa: str, db: Session, top_k: int = 4) -> Tuple[str, List[Dict[str, Any]]]:
    """Tìm kiếm vector gần nhất trong FAISS và lọc theo Khóa tuyển sinh & trạng thái PUBLISHED."""
    query_vec = vector_service.get_embedding(query, task_type="retrieval_query")
    khoa_norm = (khoa or "ALL").strip().upper()

    # Mở rộng cửa sổ tìm kiếm để tránh thiếu ngữ cảnh khi có nhiều văn bản DEPRECATED hoặc trùng lặp
    indices_row, metadata_snapshot = vector_service.search_nearest(query_vec, max(top_k * 6, 24))

    formatted_chunks = []
    citations = []
    seen_chunks = set()

    for idx in indices_row:
        if idx < 0 or idx >= len(metadata_snapshot):
            continue

        meta = metadata_snapshot[idx]
        if meta.get("status", "PUBLISHED") != "PUBLISHED":
            continue

        raw_applies = meta.get("applies_to_khoa", [])
        if isinstance(raw_applies, list):
            applies_norm = {str(x).strip().upper() for x in raw_applies if str(x).strip()}
        else:
            applies_norm = {"ALL"}

        # Nếu người hỏi thuộc nhóm ALL (Giảng viên/Admin/Khách) cho phép tra cứu toàn bộ văn bản PUBLISHED;
        # nếu là sinh viên thuộc khóa cụ thể (K21..K25) lọc đúng văn bản ALL hoặc khóa đó.
        if khoa_norm == "ALL" or "ALL" in applies_norm or khoa_norm in applies_norm:
            dedup_key = (meta.get("version_id"), meta.get("page_number"), (meta.get("content") or "")[:120])
            if dedup_key in seen_chunks:
                continue

            chunk_db = db.query(models.DocumentChunk).filter(models.DocumentChunk.faiss_id == meta["faiss_id"]).first()
            if chunk_db and chunk_db.version and chunk_db.version.status == "PUBLISHED":
                seen_chunks.add(dedup_key)
                ver = chunk_db.version
                doc_title = ver.document.title if ver.document else "Quy chế TVU"
                doc_code = ver.document.code if ver.document else ""
                khoa_str = _format_khoa_list(ver.applies_to_khoa)
                status_label = _format_version_status(ver.status)

                formatted_chunks.append(
                    f"[Nguồn: {ver.decision_number} | Mã: {doc_code} | Tên: {doc_title} | "
                    f"Trạng thái: {status_label} | Ngày hiệu lực: {ver.effective_date} | "
                    f"Áp dụng khóa: {khoa_str} | Trang: {meta['page_number']}]\n{meta['content']}"
                )
                citations.append({
                    "version_id": ver.id,
                    "page_number": meta["page_number"],
                    "decision_number": ver.decision_number,
                    "doc_title": doc_title
                })

        if len(formatted_chunks) >= top_k:
            break

    # Ghép ngữ cảnh
    context_str = "\n---\n".join(formatted_chunks)
    
    # Loại bỏ các trích dẫn trùng lặp
    unique_citations = []
    seen = set()
    for c in citations:
        key = (c["page_number"], c["decision_number"])
        if key not in seen:
            seen.add(key)
            unique_citations.append(c)

    return context_str, unique_citations


def lookup_document_status_context(
    query: str,
    db: Session,
    chat_history: Optional[List[Dict[str, Any]]] = None
) -> Tuple[str, List[Dict[str, Any]], bool, set]:
    """Tra cứu trực tiếp metadata hiệu lực văn bản trong PostgreSQL (gồm cả PUBLISHED và DEPRECATED)."""
    q_lower = " ".join((query or "").lower().split())
    is_validity_query = any(kw in q_lower for kw in VALIDITY_KEYWORDS)
    explicit_tokens = _extract_doc_lookup_tokens(query)

    recent_version_ids = set()
    recent_decisions = set()
    if chat_history:
        for turn in reversed(chat_history):
            if turn.get("sender_type") == "BOT" and turn.get("citations"):
                for cit in turn["citations"]:
                    if cit.get("version_id"):
                        recent_version_ids.add(int(cit["version_id"]))
                    if cit.get("decision_number"):
                        recent_decisions.add(str(cit["decision_number"]).strip().lower())
                break

    if not explicit_tokens and not (is_validity_query and (recent_version_ids or recent_decisions)):
        return "", [], False, set()

    records = (
        db.query(models.DocumentVersion, models.Document)
        .join(models.Document, models.DocumentVersion.document_id == models.Document.id)
        .order_by(models.DocumentVersion.id.desc())
        .all()
    )

    matched = []
    if explicit_tokens:
        for ver, doc in records:
            dec_lower = (ver.decision_number or "").lower()
            code_lower = (doc.code or "").lower()
            title_lower = (doc.title or "").lower()
            if any(
                tok.lower() in dec_lower or tok.lower() in code_lower or (len(tok) >= 4 and not tok.isdigit() and tok.lower() in title_lower)
                for tok in explicit_tokens
            ):
                matched.append((ver, doc))
    elif is_validity_query and (recent_version_ids or recent_decisions):
        for ver, doc in records:
            if ver.id in recent_version_ids or (ver.decision_number or "").strip().lower() in recent_decisions:
                matched.append((ver, doc))

    if not matched:
        if explicit_tokens and is_validity_query:
            return (
                "Hệ thống đã kiểm tra danh mục văn bản nhưng chưa tìm thấy văn bản nào khớp với số hiệu hoặc mã được hỏi.",
                [],
                True,
                set(),
            )
        return "", [], False, set()

    replaced_by_map = {}
    for ver, _ in records:
        if ver.replaces_version_id and ver.replaces_version_id not in replaced_by_map:
            replaced_by_map[ver.replaces_version_id] = ver

    lines = []
    meta_citations = []
    matched_ids = set()
    for ver, doc in matched[:5]:
        matched_ids.add(ver.id)
        khoa_str = _format_khoa_list(ver.applies_to_khoa)
        status_label = _format_version_status(ver.status)
        line = (
            f"- Số quyết định: {ver.decision_number} | Mã: {doc.code} | Tên văn bản: {doc.title} | "
            f"Trạng thái: {status_label} ({ver.status}) | Ngày hiệu lực: {ver.effective_date} | "
            f"Áp dụng cho khóa: {khoa_str}"
        )
        newer_ver = replaced_by_map.get(ver.id)
        if newer_ver:
            line += f" | Được thay thế bởi: {newer_ver.decision_number} (hiệu lực từ {newer_ver.effective_date})"
        lines.append(line)

        if ver.status == "PUBLISHED":
            meta_citations.append({
                "version_id": ver.id,
                "page_number": 1,
                "decision_number": ver.decision_number,
                "doc_title": doc.title,
            })

    return "\n".join(lines), meta_citations, False, matched_ids

STRONG_REFUSAL_PHRASES = (
    "chưa có thông tin",
    "không có thông tin",
    "chưa có dữ liệu",
    "chưa được cung cấp",
    "chưa tìm thấy",
    "không tìm thấy",
    "không đề cập",
    "không có quy định cụ thể",
    "không đủ dữ liệu",
    "không đủ thông tin",
    "không nằm trong phạm vi",
)

CONTACT_REDIRECT_PHRASES = (
    "liên hệ trực tiếp với ban đào tạo",
    "liên hệ ban đào tạo",
    "liên hệ với ban đào tạo",
    "liên hệ trực tiếp với phòng đào tạo",
    "liên hệ phòng đào tạo",
    "liên hệ với phòng đào tạo",
)

BOILERPLATE_PHRASES = (
    "chào bạn",
    "trợ lý học vụ",
    "chúc bạn học tập tốt",
    "chúc bạn",
)


def _is_unanswered_response(answer_text: str) -> bool:
    """Kiểm tra câu trả lời có hoàn toàn từ chối/chuyển hướng do thiếu dữ liệu hay không."""
    if not answer_text or not answer_text.strip():
        return True

    normalized = " ".join(answer_text.lower().split())
    has_strong_refusal = any(phrase in normalized for phrase in STRONG_REFUSAL_PHRASES)
    has_contact_redirect = any(phrase in normalized for phrase in CONTACT_REDIRECT_PHRASES)

    if not has_strong_refusal and not has_contact_redirect:
        return False

    segments = re.split(r"[\n]+|(?<=[.!?])\s+", answer_text)
    substantive_parts = []
    for seg in segments:
        seg_norm = " ".join(seg.lower().split())
        if not seg_norm:
            continue
        if (
            any(phrase in seg_norm for phrase in STRONG_REFUSAL_PHRASES)
            or any(phrase in seg_norm for phrase in CONTACT_REDIRECT_PHRASES)
            or any(phrase in seg_norm for phrase in BOILERPLATE_PHRASES)
        ):
            continue
        cleaned = re.sub(r"[\W_]+", " ", seg, flags=re.UNICODE).strip()
        if cleaned:
            substantive_parts.append(cleaned)

    remaining_len = len(" ".join(substantive_parts))
    if has_strong_refusal:
        return remaining_len < 120
    return remaining_len < 25


def _build_full_prompt(
    context_str: str,
    query: str,
    chat_history: Optional[List[Dict[str, Any]]] = None,
    metadata_context: str = ""
) -> str:
    base_prompt = SYSTEM_PROMPT_TEMPLATE.format(context=context_str or "Không có đoạn trích nội dung phù hợp.")
    if metadata_context:
        base_prompt += f"\nTHÔNG TIN HIỆU LỰC VĂN BẢN TỪ HỆ THỐNG (CẬP NHẬT TRỰC TIẾP TỪ CSDL):\n{metadata_context}\n"

    if chat_history:
        history_lines = []
        for turn in chat_history[-4:]:
            sender_type = turn.get("sender_type")
            role_label = "Sinh viên" if sender_type == "USER" else "Trợ lý"
            if sender_type == "BOT" and turn.get("citations"):
                cit_decisions = []
                for cit in turn["citations"]:
                    dec = (cit.get("decision_number") or "").strip()
                    if dec and dec not in cit_decisions:
                        cit_decisions.append(dec)
                if cit_decisions:
                    role_label = f"Trợ lý (đã trích dẫn: {', '.join(cit_decisions)})"

            content_snippet = (turn.get("content") or "").strip()
            if content_snippet:
                history_lines.append(f"- {role_label}: {content_snippet[:400]}")
        if history_lines:
            base_prompt += "\nLỊCH SỬ HỘI THOẠI GẦN ĐÂY:\n" + "\n".join(history_lines) + "\n"
    return base_prompt + f"\nCÂU HỎI CỦA SINH VIÊN: {query}"


def _prepare_rag_prompt_and_citations(
    query: str,
    khoa: str,
    db: Session,
    chat_history: Optional[List[Dict[str, Any]]] = None
) -> Tuple[Optional[str], List[Dict[str, Any]]]:
    """Chuẩn bị prompt tổng hợp (FAISS + metadata hiệu lực SQL) và danh sách trích dẫn."""
    metadata_context, meta_citations, is_explicit_not_found, matched_ids = lookup_document_status_context(
        query, db, chat_history
    )

    if is_explicit_not_found:
        full_prompt = _build_full_prompt("", query, chat_history, metadata_context=metadata_context)
        return full_prompt, []

    context_str, faiss_citations = retrieve_context(query, khoa, db)
    if not context_str.strip() and not metadata_context.strip():
        return None, []

    if matched_ids:
        faiss_citations = [c for c in faiss_citations if c.get("version_id") in matched_ids]

    merged_citations = []
    seen = set()
    for c in (meta_citations + faiss_citations):
        key = (c["page_number"], c["decision_number"])
        if key not in seen:
            seen.add(key)
            merged_citations.append(c)

    full_prompt = _build_full_prompt(context_str, query, chat_history, metadata_context=metadata_context)
    return full_prompt, merged_citations


def generate_rag_response(
    query: str,
    khoa: str,
    db: Session,
    chat_history: Optional[List[Dict[str, Any]]] = None
) -> Tuple[str, List[Dict[str, Any]]]:
    """Thực hiện luồng RAG tìm kiếm ngữ cảnh và gọi Gemini tạo câu trả lời."""
    full_prompt, citations = _prepare_rag_prompt_and_citations(query, khoa, db, chat_history)

    if full_prompt is None:
        return "Hiện tại chưa có dữ liệu quy chế áp dụng cho khóa của bạn về vấn đề này. Bạn vui lòng liên hệ Phòng Đào tạo TVU để được giải đáp cụ thể nhé.", []

    model = genai.GenerativeModel(GEMINI_TEXT_MODEL)
    response = model.generate_content(full_prompt)
    try:
        answer_text = response.text or ""
    except ValueError:
        answer_text = "Hiện tại hệ thống chưa thể tạo câu trả lời phù hợp cho nội dung này. Vui lòng diễn đạt lại câu hỏi hoặc liên hệ Ban Đào tạo TVU."
    final_citations = [] if _is_unanswered_response(answer_text) else citations

    return answer_text, final_citations


def generate_rag_response_stream(
    query: str,
    khoa: str,
    db: Session,
    chat_history: Optional[List[Dict[str, Any]]] = None
):
    """
    Generator sinh câu trả lời RAG dạng Streaming từng chunk chữ.
    """
    full_prompt, citations = _prepare_rag_prompt_and_citations(query, khoa, db, chat_history)

    if full_prompt is None:
        yield {
            "type": "content",
            "text": "Hiện tại chưa có dữ liệu quy chế áp dụng cho khóa của bạn về vấn đề này. Bạn vui lòng liên hệ Phòng Đào tạo TVU để được giải đáp cụ thể nhé."
        }
        yield {
            "type": "citations",
            "citations": []
        }
        return

    model = genai.GenerativeModel(GEMINI_TEXT_MODEL)
    # Trong google.generativeai, streaming được bật qua tham số stream=True
    response_stream = model.generate_content(full_prompt, stream=True)
    full_response_text = ""

    # Bắn từng đoạn chữ sinh ra về router
    for chunk in response_stream:
        try:
            chunk_text = chunk.text
            if chunk_text:
                full_response_text += chunk_text
                yield {
                    "type": "content",
                    "text": chunk_text
                }
        except Exception:
            continue

    # Chỉ gửi danh sách trích dẫn nguồn nếu câu trả lời thực sự có căn cứ (không phải câu từ chối)
    final_citations = [] if _is_unanswered_response(full_response_text) else citations
    yield {
        "type": "citations",
        "citations": final_citations
    }
