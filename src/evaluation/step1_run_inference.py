import os
import sys
import re
import json
import time

EVAL_DIR = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.abspath(os.path.join(EVAL_DIR, "..", "tvuchat-backend"))
INPUT_FILE = os.path.join(EVAL_DIR, "tvuchat_ground_truth_40.json")
OUTPUT_FILE = os.path.join(EVAL_DIR, "raw_predictions.json")

# Đặt thư mục làm việc về tvuchat-backend để nạp đúng .env và data/faiss_index/
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)
os.chdir(BACKEND_DIR)

import google.generativeai as genai
from app.db.session import SessionLocal
from app.services.gemini_service import (
    GEMINI_TEXT_MODEL,
    SYSTEM_PROMPT_TEMPLATE,
    retrieve_context,
    _is_unanswered_response,
)


def _extract_retry_delay(err: Exception, default: float = 20.0) -> float:
    msg = str(err)
    m = re.search(r"retry in (\d+(?:\.\d+)?)s", msg, re.IGNORECASE)
    if m:
        return float(m.group(1)) + 2.0
    m2 = re.search(r"seconds:\s*(\d+)", msg, re.IGNORECASE)
    if m2:
        return float(m2.group(1)) + 2.0
    return default


def query_tvuchat_rag(question: str, db, khoa: str = "ALL") -> dict:
    """Chạy trực tiếp lõi RAG (FAISS + Gemini) để thu thập cả câu trả lời và ngữ cảnh truy xuất."""
    max_retries = 4
    for attempt in range(max_retries):
        try:
            context_str, citations = retrieve_context(question, khoa=khoa, db=db)
            retrieved_contexts = [c.strip() for c in context_str.split("\n---\n") if c.strip()]

            if not context_str.strip():
                return {
                    "actual_answer": "Hiện tại chưa có dữ liệu quy chế áp dụng cho khóa của bạn về vấn đề này. Bạn vui lòng liên hệ Phòng Đào tạo TVU để được giải đáp cụ thể nhé.",
                    "retrieved_contexts": [],
                    "citations": [],
                }

            full_prompt = (
                SYSTEM_PROMPT_TEMPLATE.format(context=context_str)
                + f"\n\nCÂU HỎI CỦA SINH VIÊN: {question}"
            )
            model = genai.GenerativeModel(GEMINI_TEXT_MODEL)
            response = model.generate_content(full_prompt)
            answer_text = response.text or ""
            final_citations = [] if _is_unanswered_response(answer_text) else citations

            return {
                "actual_answer": answer_text,
                "retrieved_contexts": retrieved_contexts,
                "citations": final_citations,
            }
        except Exception as e:
            err_msg = str(e).lower()
            if ("429" in err_msg or "quota" in err_msg or "rate limit" in err_msg) and attempt < max_retries - 1:
                delay = _extract_retry_delay(e)
                print(f"  [WARN] Cham gioi han 429, doi {delay:.1f}s roi thu lai...")
                time.sleep(delay)
                continue
            raise


def main(limit: int = None):
    with open(INPUT_FILE, "r", encoding="utf-8") as f:
        dataset = json.load(f)

    test_cases = dataset["test_cases"]
    if limit is not None and limit > 0:
        test_cases = test_cases[:limit]

    results = []
    db = SessionLocal()
    try:
        for idx, item in enumerate(test_cases, start=1):
            print(f"[{idx}/{len(test_cases)}] Dang chay {item['id']} ({item['group_code']})...")
            start_time = time.perf_counter()
            try:
                rag_out = query_tvuchat_rag(item["question"], db=db, khoa="ALL")
                actual_answer = rag_out["actual_answer"]
                retrieved_contexts = rag_out["retrieved_contexts"]
                citations = rag_out["citations"]
                status = "success"
            except Exception as e:
                actual_answer = f"ERROR: {str(e)}"
                retrieved_contexts = []
                citations = []
                status = "error"
            latency = round(time.perf_counter() - start_time, 2)

            results.append({
                **item,
                "actual_answer": actual_answer,
                "retrieved_contexts": retrieved_contexts,
                "citations": citations,
                "latency_sec": latency,
                "status": status,
            })

            # Giãn nhịp 2.5s giữa các request để tránh chạm giới hạn RPM Free Tier
            if idx < len(test_cases):
                time.sleep(2.5)
    finally:
        db.close()

    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False, indent=2)

    print(f"Hoan tat Step 1! Da luu {len(results)} ket qua suy luan tai: {OUTPUT_FILE}")


if __name__ == "__main__":
    main()
