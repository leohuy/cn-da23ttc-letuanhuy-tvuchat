import os
import json
from collections import defaultdict

EVAL_DIR = os.path.dirname(os.path.abspath(__file__))
INPUT_FILE = os.path.join(EVAL_DIR, "evaluated_results.json")
EXCEL_OUTPUT = os.path.join(EVAL_DIR, "ket_qua_danh_gia_ragas_tvuchat.xlsx")

GROUP_ORDER = [
    ("direct_lookup", "Tra cứu quy định trực tiếp"),
    ("natural_multihop", "Diễn đạt tự nhiên và tổng hợp"),
    ("out_of_scope", "Câu hỏi ngoài phạm vi dữ liệu"),
]


def main():
    with open(INPUT_FILE, "r", encoding="utf-8") as f:
        data = json.load(f)

    grouped = defaultdict(list)
    for row in data:
        grouped[row.get("group_code", "direct_lookup")].append(row)

    summary_rows = []
    for code, display_name in GROUP_ORDER:
        items = grouped.get(code, [])
        n = len(items)
        if n == 0:
            continue
        avg_recall = round(sum(float(x.get("context_recall", 0.0)) for x in items) / n, 2)
        avg_faith = round(sum(float(x.get("faithfulness", 0.0)) for x in items) / n, 2)
        avg_relevancy = round(sum(float(x.get("answer_relevancy", 0.0)) for x in items) / n, 2)
        summary_rows.append({
            "Nhóm câu hỏi": display_name,
            "Số câu": n,
            "Độ phủ ngữ cảnh": avg_recall,
            "Tính trung thực": avg_faith,
            "Độ bám sát": avg_relevancy,
        })

    total_n = len(data)
    if total_n > 0:
        summary_rows.append({
            "Nhóm câu hỏi": "Trung bình",
            "Số câu": total_n,
            "Độ phủ ngữ cảnh": round(sum(float(x.get("context_recall", 0.0)) for x in data) / total_n, 2),
            "Tính trung thực": round(sum(float(x.get("faithfulness", 0.0)) for x in data) / total_n, 2),
            "Độ bám sát": round(sum(float(x.get("answer_relevancy", 0.0)) for x in data) / total_n, 2),
        })

    print("\n=== BẢNG 4.10 KẾT QUẢ CHẤM ĐIỂM TỰ ĐỘNG THEO BA CHỈ SỐ RAGAS ===")
    header = f"{'Nhóm câu hỏi':<34} | {'Số câu':>6} | {'Độ phủ ngữ cảnh':>15} | {'Tính trung thực':>15} | {'Độ bám sát':>10}"
    print(header)
    print("-" * len(header))
    for r in summary_rows:
        print(
            f"{r['Nhóm câu hỏi']:<34} | {r['Số câu']:>6} | "
            f"{r['Độ phủ ngữ cảnh']:>15.2f} | {r['Tính trung thực']:>15.2f} | {r['Độ bám sát']:>10.2f}"
        )

    try:
        import pandas as pd
        df_summary = pd.DataFrame(summary_rows)
        df_detail = pd.DataFrame(data)
        detail_cols = [
            "id", "group", "category", "question", "ground_truth",
            "actual_answer", "context_recall", "faithfulness",
            "answer_relevancy", "latency_sec", "reason",
        ]
        existing_cols = [c for c in detail_cols if c in df_detail.columns]
        with pd.ExcelWriter(EXCEL_OUTPUT, engine="openpyxl") as writer:
            df_summary.to_excel(writer, sheet_name="Bang_4_10_RAGAS", index=False)
            df_detail[existing_cols].to_excel(writer, sheet_name="Chi_tiet_40_cau", index=False)
        print(f"\nDa xuat bao cao Excel tai: {EXCEL_OUTPUT}")
    except ImportError:
        print("\n[INFO] Chua cai pandas/openpyxl nen bo qua buoc xuat file Excel (bang tong hop da in o tren).")


if __name__ == "__main__":
    main()
