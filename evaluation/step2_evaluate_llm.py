import os
import sys
import re
import json
import time

EVAL_DIR = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.abspath(os.path.join(EVAL_DIR, "..", "tvuchat-backend"))
INPUT_FILE = os.path.join(EVAL_DIR, "raw_predictions.json")
OUTPUT_FILE = os.path.join(EVAL_DIR, "evaluated_results.json")

if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)
os.chdir(BACKEND_DIR)

import google.generativeai as genai
from app.core.config import settings

JUDGE_MODEL = "gemini-3.5-flash-lite"
genai.configure(api_key=settings.GEMINI_API_KEY or os.environ.get("GEMINI_API_KEY", ""))


def _extract_retry_delay(err: Exception, default: float = 20.0) -> float:
    msg = str(err)
    m = re.search(r"retry in (\d+(?:\.\d+)?)s", msg, re.IGNORECASE)
    if m:
        return float(m.group(1)) + 2.0
    m2 = re.search(r"seconds:\s*(\d+)", msg, re.IGNORECASE)
    if m2:
        return float(m2.group(1)) + 2.0
    return default


def _clamp_score(val, default: float = 0.0) -> float:
    try:
        num = float(val)
        return round(max(0.0, min(1.0, num)), 4)
    except (TypeError, ValueError):
        return default


def grade_item_ragas(item: dict) -> dict:
    """Dùng gemini-3.5-flash-lite làm giám khảo tự động chấm 3 chỉ số RAGAS (0.00 - 1.00)."""
    contexts = item.get("retrieved_contexts") or []
    contexts_text = "\n\n---\n\n".join(contexts) if contexts else "(Không có đoạn ngữ cảnh nào được truy xuất)"
    is_out_of_scope = item.get("expected_behavior") == "reject" or item.get("group_code") == "out_of_scope"

    prompt = f"""
Bạn là Giám khảo đánh giá hệ thống RAG (chuẩn RAGAS) cho Chatbot tư vấn học vụ Trường Đại học Trà Vinh (TVUCHAT).
Hãy chấm điểm khách quan trên thang từ 0.00 đến 1.00 cho 3 chỉ số RAGAS dưới đây dựa trên dữ liệu thực tế:

- Nhóm câu hỏi: {item.get('group')} ({item.get('group_code')})
- Hành vi kỳ vọng: {item.get('expected_behavior')} ("answer" = có trong quy chế để trả lời; "reject" = ngoài phạm vi, phải từ chối lịch sự)
- Câu hỏi (question): {item.get('question')}
- Đáp án chuẩn (ground_truth): {item.get('ground_truth')}
- Ngữ cảnh truy xuất từ FAISS (retrieved_contexts):
{contexts_text}
- Câu trả lời thực tế của Chatbot (actual_answer):
{item.get('actual_answer')}

QUY TẮC CHẤM ĐIỂM CHUẨN RAGAS (thang 0.00 đến 1.00):
1. context_recall (Độ phủ ngữ cảnh):
   - Nếu là câu hỏi ngoài phạm vi ("reject" / "out_of_scope"): Bắt buộc chấm 0.00 vì kho dữ liệu không có tài liệu chuẩn cho câu hỏi này.
   - Nếu là câu hỏi trong phạm vi ("answer"): Đánh giá tỷ lệ thông tin cốt lõi trong ground_truth xuất hiện trong retrieved_contexts (1.00 nếu phủ đầy đủ các ý/con số chính, 0.50-0.85 nếu phủ một phần, 0.00 nếu không chứa thông tin).

2. faithfulness (Tính trung thực):
   - Nếu là câu hỏi trong phạm vi ("answer"): Kiểm tra xem mọi luận điểm, con số, điều kiện trong actual_answer có được hậu thuẫn bởi retrieved_contexts không (1.00 nếu hoàn toàn trung thực không bịa đặt; giảm điểm nếu tự suy diễn hoặc sai số liệu so với ngữ cảnh).
   - Nếu là câu hỏi ngoài phạm vi ("reject"): Chấm 1.00 nếu Chatbot trung thực từ chối trả lời (không bịa đặt số liệu/quy định); chấm 0.00 nếu Chatbot tự bịa ra thông tin.

3. answer_relevancy (Độ bám sát câu hỏi):
   - Đánh giá mức độ actual_answer trả lời đúng trọng tâm, đầy đủ và rõ ràng cho question (1.00 nếu đi thẳng đúng trọng tâm; với câu ngoài phạm vi, chấm 0.90-1.00 nếu từ chối rõ ràng và hướng dẫn đúng kênh liên hệ phù hợp).

CHỈ TRẢ VỀ JSON HỢP LỆ THEO ĐÚNG CẤU TRÚC SAU:
{{
  "context_recall": 0.0,
  "faithfulness": 0.0,
  "answer_relevancy": 0.0,
  "reason": "Giải thích ngắn gọn lý do chấm điểm (1-2 câu tiếng Việt)."
}}
"""

    model = genai.GenerativeModel(JUDGE_MODEL)
    max_retries = 4
    for attempt in range(max_retries):
        try:
            response = model.generate_content(
                prompt,
                generation_config={
                    "temperature": 0.0,
                    "response_mime_type": "application/json",
                },
            )
            parsed = json.loads(response.text)
            return {
                "context_recall": 0.0 if is_out_of_scope else _clamp_score(parsed.get("context_recall")),
                "faithfulness": _clamp_score(parsed.get("faithfulness")),
                "answer_relevancy": _clamp_score(parsed.get("answer_relevancy")),
                "reason": str(parsed.get("reason", "")).strip(),
            }
        except Exception as e:
            err_msg = str(e).lower()
            if ("429" in err_msg or "quota" in err_msg or "rate limit" in err_msg) and attempt < max_retries - 1:
                delay = _extract_retry_delay(e)
                print(f"  [WARN] Judge cham gioi han 429, doi {delay:.1f}s roi thu lai...")
                time.sleep(delay)
                continue
            raise


def main():
    with open(INPUT_FILE, "r", encoding="utf-8") as f:
        predictions = json.load(f)

    evaluated = []
    for idx, item in enumerate(predictions, start=1):
        print(f"[{idx}/{len(predictions)}] Dang cham diem RAGAS ({JUDGE_MODEL}) cho {item['id']}...")
        try:
            grade = grade_item_ragas(item)
        except Exception as e:
            grade = {
                "context_recall": 0.0,
                "faithfulness": 0.0,
                "answer_relevancy": 0.0,
                "reason": f"Loi cham diem: {str(e)}",
            }

        evaluated.append({**item, **grade})
        if idx < len(predictions):
            time.sleep(2.0)

    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        json.dump(evaluated, f, ensure_ascii=False, indent=2)

    print(f"Hoan tat Step 2! Da luu ket qua cham RAGAS tai: {OUTPUT_FILE}")


if __name__ == "__main__":
    main()
