import argparse
import step1_run_inference
import step2_evaluate_llm
import step3_summarize_report


def main():
    parser = argparse.ArgumentParser(description="Chạy quy trình đánh giá RAGAS tự động cho TVUCHAT (40 câu).")
    parser.add_argument(
        "--skip-inference",
        action="store_true",
        help="Bỏ qua bước 1 nếu đã có raw_predictions.json và chỉ chạy lại bước chấm điểm + tổng hợp.",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Giới hạn số câu chạy thử (VD: --limit 3 để test nhanh).",
    )
    args = parser.parse_args()

    if not args.skip_inference:
        print("=== BƯỚC 1: CHẠY SUY LUẬN RAG TRÊN TẬP KIỂM THỬ ===")
        step1_run_inference.main(limit=args.limit)

    print("\n=== BƯỚC 2: CHẤM ĐIỂM TỰ ĐỘNG RAGAS VỚI GEMINI-3.5-FLASH-LITE ===")
    step2_evaluate_llm.main()

    print("\n=== BƯỚC 3: TỔNG HỢP BẢNG 4.10 & XUẤT BÁO CÁO ===")
    step3_summarize_report.main()


if __name__ == "__main__":
    main()

