import os
import re
import time
import pickle
import threading
from pathlib import Path
import faiss
import numpy as np
from typing import List, Dict, Any
import google.generativeai as genai
from app.core.config import settings

genai.configure(api_key=settings.GEMINI_API_KEY)

BASE_BACKEND_DIR = Path(__file__).resolve().parents[2]
INDEX_DIR = BASE_BACKEND_DIR / "data" / "faiss_index"
INDEX_PATH = str(INDEX_DIR / "index.faiss")
METADATA_PATH = str(INDEX_DIR / "metadata.pkl")

class VectorStoreService:
    def __init__(self):
        self.dimension = 768  # Kích thước vector chuẩn tương thích FAISS
        self.index = None
        self.metadata_store: List[Dict[str, Any]] = []
        self.embedding_model = "gemini-embedding-001"
        self._lock = threading.Lock()
        self._load_or_create_index()

    def _load_or_create_index(self):
        """Khôi phục FAISS Index từ đĩa hoặc tạo mới nếu chưa tồn tại."""
        os.makedirs(os.path.dirname(INDEX_PATH), exist_ok=True)
        if os.path.exists(INDEX_PATH) and os.path.exists(METADATA_PATH):
            try:
                self.index = faiss.read_index(INDEX_PATH)
                with open(METADATA_PATH, "rb") as f:
                    self.metadata_store = pickle.load(f)
                print(f"[INFO] Khoi phuc FAISS index thanh cong: {self.index.ntotal} vectors")
            except Exception as e:
                print(f"[WARN] Khong the doc index cu ({e}), tao index moi...")
                self.index = faiss.IndexFlatL2(self.dimension)
                self.metadata_store = []
        else:
            self.index = faiss.IndexFlatL2(self.dimension)
            self.metadata_store = []

    def save_index(self):
        """Lưu trạng thái FAISS Index và Metadata xuống đĩa an toàn (atomic replace)."""
        os.makedirs(os.path.dirname(INDEX_PATH), exist_ok=True)
        tmp_index = f"{INDEX_PATH}.tmp"
        tmp_meta = f"{METADATA_PATH}.tmp"
        faiss.write_index(self.index, tmp_index)
        with open(tmp_meta, "wb") as f:
            pickle.dump(self.metadata_store, f)
        os.replace(tmp_index, INDEX_PATH)
        os.replace(tmp_meta, METADATA_PATH)

    def save_metadata(self):
        """Chỉ lưu tệp metadata.pkl xuống đĩa an toàn khi vector trong index.faiss không thay đổi."""
        os.makedirs(os.path.dirname(METADATA_PATH), exist_ok=True)
        tmp_meta = f"{METADATA_PATH}.tmp"
        with open(tmp_meta, "wb") as f:
            pickle.dump(self.metadata_store, f)
        os.replace(tmp_meta, METADATA_PATH)

    def _is_rate_limit_error(self, err: Exception) -> bool:
        msg = str(err).lower()
        return "429" in msg or "quota" in msg or "rate limit" in msg or "resourceexhausted" in msg

    def _extract_retry_delay(self, err: Exception, default: float = 25.0) -> float:
        msg = str(err)
        m = re.search(r"retry in (\d+(?:\.\d+)?)s", msg, re.IGNORECASE)
        if m:
            return float(m.group(1)) + 2.0
        m2 = re.search(r"seconds:\s*(\d+)", msg, re.IGNORECASE)
        if m2:
            return float(m2.group(1)) + 2.0
        return default

    def get_embedding(self, text: str, task_type: str = "retrieval_document") -> List[float]:
        """Tạo Vector Embedding đơn lẻ (có tự động chờ và thử lại khi gặp giới hạn 429 Free Tier)."""
        max_retries = 5
        for attempt in range(max_retries):
            try:
                result = genai.embed_content(
                    model=self.embedding_model,
                    content=text,
                    task_type=task_type,
                    output_dimensionality=self.dimension
                )
                return result['embedding']
            except Exception as e:
                if self._is_rate_limit_error(e) and attempt < max_retries - 1:
                    delay = self._extract_retry_delay(e)
                    print(f"[WARN] Embedding cham gioi han 429, doi {delay:.1f}s roi thu lai ({attempt + 1}/{max_retries})...")
                    time.sleep(delay)
                    continue
                if not self._is_rate_limit_error(e):
                    # Fallback không truyền task_type nếu model yêu cầu tham số tối giản
                    result = genai.embed_content(
                        model=self.embedding_model,
                        content=text,
                        output_dimensionality=self.dimension
                    )
                    return result['embedding']
                raise

    def get_batch_embeddings(self, texts: List[str], batch_size: int = 10) -> List[List[float]]:
        """Tạo Vector Embeddings theo lô (Batch) kèm điều tiết tốc độ và retry khi gặp 429."""
        all_embeddings: List[List[float]] = []
        total_batches = (len(texts) + batch_size - 1) // batch_size

        for batch_idx, i in enumerate(range(0, len(texts), batch_size)):
            batch = texts[i:i + batch_size]

            # Giãn nhịp nhẹ giữa các batch để tránh vượt ngưỡng 30.000 tokens/phút trên Free Tier
            if batch_idx > 0:
                time.sleep(2.0)

            max_retries = 5
            batch_success = False
            for attempt in range(max_retries):
                try:
                    res = genai.embed_content(
                        model=self.embedding_model,
                        content=batch,
                        task_type="retrieval_document",
                        output_dimensionality=self.dimension
                    )
                    embeddings = res.get('embedding', [])
                    all_embeddings.extend(embeddings)
                    batch_success = True
                    break
                except Exception as e:
                    if self._is_rate_limit_error(e) and attempt < max_retries - 1:
                        delay = self._extract_retry_delay(e)
                        print(f"[WARN] Batch {batch_idx + 1}/{total_batches} gap 429, doi {delay:.1f}s roi thu lai...")
                        time.sleep(delay)
                        continue
                    print(f"[WARN] Batch embedding gap loi ({e}), fallback sang embed tung text...")
                    break

            if not batch_success:
                for item in batch:
                    vec = self.get_embedding(item, task_type="retrieval_document")
                    all_embeddings.append(vec)
                    time.sleep(0.5)

        return all_embeddings

    def search_nearest(self, query_vec: List[float], k: int):
        """Tìm kiếm k vector gần nhất an toàn đa luồng, trả về (indices_row, metadata_snapshot)."""
        with self._lock:
            if self.index is None or self.index.ntotal == 0:
                return [], []
            search_k = min(k, self.index.ntotal)
            _, indices = self.index.search(np.array([query_vec], dtype=np.float32), search_k)
            return list(indices[0]), list(self.metadata_store)

    def add_chunks(self, chunks: List[Dict[str, Any]]) -> List[int]:
        """Tạo Embedding cho các chunk theo batch và nạp vào FAISS Index."""
        if not chunks:
            return []

        texts = [chunk["content"] for chunk in chunks]
        print(f"[INFO] Dang tao embedding cho {len(texts)} chunks...")
        embeddings = self.get_batch_embeddings(texts, batch_size=10)
        if len(embeddings) != len(chunks):
            raise RuntimeError(
                f"So luong vector embedding ({len(embeddings)}) khong khop so chunks ({len(chunks)})."
            )
        embeddings_np = np.array(embeddings, dtype=np.float32)
        if embeddings_np.ndim != 2 or embeddings_np.shape[1] != self.dimension:
            raise RuntimeError(
                f"Kich thuoc ma tran embedding khong hop le: {embeddings_np.shape}."
            )

        with self._lock:
            assigned_ids = []
            start_id = max((m.get("faiss_id", -1) for m in self.metadata_store), default=-1) + 1

            for idx, chunk in enumerate(chunks):
                faiss_id = start_id + idx
                assigned_ids.append(faiss_id)

                self.metadata_store.append({
                    "faiss_id": faiss_id,
                    "content": chunk["content"],
                    "page_number": chunk["page_number"],
                    "version_id": chunk["version_id"],
                    "applies_to_khoa": chunk["applies_to_khoa"],
                    "status": chunk["status"]
                })

            self.index.add(embeddings_np)
            self.save_index()

        print(f"[SUCCESS] Da nap thanh cong {len(chunks)} chunks vao FAISS.")
        return assigned_ids

    def remove_version(self, version_id: int) -> int:
        """Xóa toàn bộ vector thuộc version_id khỏi FAISS Index và giữ nguyên faiss_id các chunk còn lại."""
        with self._lock:
            if not self.metadata_store or self.index is None or self.index.ntotal == 0:
                return 0

            keep_indices = [
                i for i, meta in enumerate(self.metadata_store)
                if meta.get("version_id") != version_id
            ]
            removed_count = len(self.metadata_store) - len(keep_indices)
            if removed_count == 0:
                return 0

            new_index = faiss.IndexFlatL2(self.dimension)
            new_metadata = []

            if keep_indices:
                vectors = np.array([self.index.reconstruct(i) for i in keep_indices], dtype=np.float32)
                new_index.add(vectors)
                new_metadata = [self.metadata_store[i] for i in keep_indices]

            self.index = new_index
            self.metadata_store = new_metadata
            self.save_index()

        print(f"[INFO] Da xoa {removed_count} vectors cua version_id={version_id} khoi FAISS.")
        return removed_count

    def update_version_status(self, version_id: int, new_status: str) -> int:
        """Cập nhật trạng thái PUBLISHED/DEPRECATED của các vector thuộc version_id trong metadata_store."""
        with self._lock:
            if not self.metadata_store:
                return 0

            updated_count = 0
            for meta in self.metadata_store:
                if meta.get("version_id") == version_id:
                    meta["status"] = new_status
                    updated_count += 1

            if updated_count > 0:
                self.save_metadata()

        return updated_count

vector_service = VectorStoreService()
