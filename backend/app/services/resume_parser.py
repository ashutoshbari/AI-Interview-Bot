"""
Advanced Multi-Page, Multi-Column & OCR Resume Parser (Module 3).
Supports PDF (with multi-column layout awareness, tables, and scanned PDF OCR fallback),
DOCX (paragraphs, tables, headers/footers), and DOC files.
"""

import logging
from pathlib import Path
from typing import Dict, List, Tuple

from app.config import settings

logger = logging.getLogger(__name__)


def _extract_pdf_page_layout(page) -> str:
    """
    Extract text from a single pdfplumber page while preserving multi-column order
    and appending any structured table cells.
    """
    parts: List[str] = []
    width = float(getattr(page, "width", 0) or 0)

    # Detect two-column layout if words cluster cleanly on left and right halves
    words = page.extract_words() or []
    if width > 200 and len(words) > 20:
        mid = width * 0.48
        left_words = [w for w in words if float(w["x1"]) <= mid + 15]
        right_words = [w for w in words if float(w["x0"]) >= mid - 15]
        # Only split into columns if both halves have meaningful content and minimal crossing
        crossing = [w for w in words if float(w["x0"]) < mid - 25 and float(w["x1"]) > mid + 25]
        if len(left_words) > 10 and len(right_words) > 10 and len(crossing) < max(3, len(words) * 0.08):
            left_crop = page.crop((0, 0, mid, float(page.height)))
            right_crop = page.crop((mid, 0, width, float(page.height)))
            lt = (left_crop.extract_text(layout=False) or "").strip()
            rt = (right_crop.extract_text(layout=False) or "").strip()
            if lt:
                parts.append(lt)
            if rt:
                parts.append(rt)

    if not parts:
        std_text = (page.extract_text(layout=True) or page.extract_text() or "").strip()
        if std_text:
            parts.append(std_text)

    # Extract tables explicitly so tabular skills/experience are never dropped
    try:
        tables = page.extract_tables() or []
        for tbl in tables:
            row_lines = []
            for row in tbl:
                cells = [str(c).strip().replace("\n", " ") for c in (row or []) if c and str(c).strip()]
                if cells:
                    row_lines.append(" | ".join(cells))
            if row_lines:
                table_block = "\n".join(row_lines)
                if table_block not in "\n".join(parts):
                    parts.append(table_block)
    except Exception:
        pass

    return "\n".join(parts).strip()


def _ocr_scanned_pdf(file_path: str) -> Tuple[str, str]:
    """Fallback OCR for scanned PDFs using Gemini multimodal or pytesseract."""
    # 1. Try local pytesseract + pdf2image if available
    try:
        import pytesseract  # type: ignore
        from pdf2image import convert_from_path  # type: ignore

        images = convert_from_path(file_path)
        ocr_pages = [pytesseract.image_to_string(img) for img in images]
        combined = "\n".join(p.strip() for p in ocr_pages if p.strip())
        if len(combined) >= 40:
            return combined, "tesseract_ocr"
    except Exception:
        pass

    # 2. Try Gemini multimodal PDF extraction if configured
    api_key = (settings.GEMINI_API_KEY or "").strip()
    if api_key and not api_key.startswith("your_") and api_key != "YOUR_GEMINI_API_KEY_HERE":
        try:
            import google.generativeai as genai

            genai.configure(api_key=api_key)
            pdf_bytes = Path(file_path).read_bytes()
            model = genai.GenerativeModel(model_name=settings.GEMINI_MODEL)
            resp = model.generate_content(
                [
                    {
                        "mime_type": "application/pdf",
                        "data": pdf_bytes,
                    },
                    (
                        "Transcribe ALL text from EVERY page of this resume verbatim, "
                        "preserving section headings, bullet points, tables, and project details. "
                        "Do not summarize or invent anything."
                    ),
                ]
            )
            txt = (getattr(resp, "text", "") or "").strip()
            if len(txt) >= 40:
                return txt, "gemini_ocr"
        except Exception as exc:
            logger.warning(f"Gemini PDF OCR fallback failed: {exc}")

    return "", "none"


def extract_text_from_pdf_with_meta(file_path: str) -> Tuple[str, Dict]:
    """Extract text from all pages of a PDF, with multi-column & OCR fallback."""
    page_count = 0
    method = "pdfplumber"
    try:
        import pdfplumber

        text_parts: List[str] = []
        with pdfplumber.open(file_path) as pdf:
            page_count = len(pdf.pages)
            for idx, page in enumerate(pdf.pages, start=1):
                page_text = _extract_pdf_page_layout(page)
                if page_text:
                    text_parts.append(f"[Page {idx}]\n{page_text}")
        combined = "\n\n".join(text_parts).strip()

        if len(combined) < 80:
            ocr_text, ocr_method = _ocr_scanned_pdf(file_path)
            if len(ocr_text) > len(combined):
                combined = ocr_text
                method = ocr_method

        return combined, {"page_count": max(1, page_count), "extraction_method": method}
    except Exception as e:
        logger.error(f"PDF extraction error: {e}")
        return "", {"page_count": max(1, page_count), "extraction_method": "error"}


def extract_text_from_pdf(file_path: str) -> str:
    text, _ = extract_text_from_pdf_with_meta(file_path)
    return text


def extract_text_from_docx_with_meta(file_path: str) -> Tuple[str, Dict]:
    """Extract paragraphs, tables, and headers/footers from DOCX."""
    try:
        from docx import Document

        doc = Document(file_path)
        blocks: List[str] = []

        # Headers / footers
        for section in doc.sections:
            for hdr_p in section.header.paragraphs:
                if hdr_p.text.strip():
                    blocks.append(hdr_p.text.strip())

        for p in doc.paragraphs:
            if p.text.strip():
                blocks.append(p.text.strip())

        for table in doc.tables:
            for row in table.rows:
                cells = [cell.text.strip().replace("\n", " ") for cell in row.cells if cell.text.strip()]
                # Deduplicate merged cells
                deduped = list(dict.fromkeys(cells))
                if deduped:
                    blocks.append(" | ".join(deduped))

        combined = "\n".join(blocks).strip()
        est_pages = max(1, (len(combined) // 2500) + 1)
        return combined, {"page_count": est_pages, "extraction_method": "python_docx_full"}
    except Exception as e:
        logger.error(f"DOCX extraction error: {e}")
        return "", {"page_count": 1, "extraction_method": "error"}


def extract_text_from_docx(file_path: str) -> str:
    text, _ = extract_text_from_docx_with_meta(file_path)
    return text


def extract_resume_with_metadata(file_path: str) -> Tuple[str, Dict]:
    """Extract complete resume text and parsing metadata."""
    path = Path(file_path)
    ext = path.suffix.lower()

    if ext == ".pdf":
        text, meta = extract_text_from_pdf_with_meta(file_path)
    elif ext in (".docx", ".doc"):
        text, meta = extract_text_from_docx_with_meta(file_path)
    else:
        raise ValueError(f"Unsupported file type: {ext}")

    if not text.strip():
        raise ValueError(
            "Could not extract any text from the uploaded resume. If this is a scanned PDF, ensure it is readable."
        )

    meta["char_count"] = len(text.strip())
    return text.strip(), meta


def extract_resume_text(file_path: str) -> str:
    """Backward-compatible wrapper returning plain extracted text."""
    text, _ = extract_resume_with_metadata(file_path)
    return text
