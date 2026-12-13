import io
import os
import html
from datetime import datetime
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.colors import HexColor, white
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, HRFlowable, Image, KeepTogether
)
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT

# Corporate Color Palette — ASHVANCE TECH Brand Colors
PRIMARY = HexColor("#0088CC")      # Electric Cyan / Corporate Blue
SECONDARY = HexColor("#0F172A")    # Deep Navy
NAVY_DARK = HexColor("#0A0F1D")    # Dark Slate
ACCENT_PURPLE = HexColor("#7C3AED")# Violet Accent
SURFACE_LIGHT = HexColor("#F8FAFC")# Soft Light Background
BORDER_COLOR = HexColor("#E2E8F0") # Subtle Border
TEXT_PRIMARY = HexColor("#0F172A") # High contrast Charcoal
TEXT_MUTED = HexColor("#64748B")   # Slate Gray
GREEN = HexColor("#10B981")        # Emerald Success
AMBER = HexColor("#F59E0B")        # Amber Warning
RED = HexColor("#EF4444")          # Crimson Alert


def _clean_text(val) -> str:
    """Safely escape and stringify text for ReportLab XML/HTML paragraphs."""
    if val is None:
        return ""
    if isinstance(val, (int, float)):
        return str(val)
    if isinstance(val, dict):
        title = val.get("title") or val.get("topic") or val.get("name") or ""
        detail = val.get("detail") or val.get("description") or val.get("resource") or ""
        if title and detail:
            return f"<b>{html.escape(str(title))}</b>: {html.escape(str(detail))}"
        return html.escape(str(title or detail or str(val)))
    return html.escape(str(val))


def _score_color(score: float) -> HexColor:
    if score >= 75:
        return GREEN
    elif score >= 50:
        return AMBER
    return RED


def _rec_color(rec: str) -> HexColor:
    rec_str = str(rec).lower()
    if "strong" in rec_str or "hire" in rec_str and "no" not in rec_str and "needs" not in rec_str:
        return GREEN
    elif "needs" in rec_str or "maybe" in rec_str or "under review" in rec_str:
        return AMBER
    return RED


def generate_pdf_report(
    candidate_name: str,
    position: str,
    report: dict,
    records: list[dict] | None = None,
) -> bytes:
    """
    Generate a world-class, executive-ready PDF interview assessment report
    branded for ASHVANCE TECH — Smart Interview AI.
    """
    def _build_pdf(include_logo: bool) -> bytes:
        buffer = io.BytesIO()
        doc = SimpleDocTemplate(
            buffer,
            pagesize=A4,
            rightMargin=36,
            leftMargin=36,
            topMargin=36,
            bottomMargin=36
        )

        story = []

        # --- Typography Styles ---
        brand_title_style = ParagraphStyle(
            "BrandTitle", fontSize=18, textColor=SECONDARY, fontName="Helvetica-Bold", leading=22
        )
        product_sub_style = ParagraphStyle(
            "ProductSub", fontSize=10, textColor=PRIMARY, fontName="Helvetica-Bold", leading=14, spaceBefore=2
        )
        tagline_style = ParagraphStyle(
            "Tagline", fontSize=8, textColor=TEXT_MUTED, fontName="Helvetica", leading=11
        )
        meta_label_style = ParagraphStyle(
            "MetaLabel", fontSize=8, textColor=TEXT_MUTED, fontName="Helvetica", alignment=TA_RIGHT
        )
        meta_val_style = ParagraphStyle(
            "MetaVal", fontSize=9, textColor=TEXT_PRIMARY, fontName="Helvetica-Bold", alignment=TA_RIGHT
        )

        section_heading_style = ParagraphStyle(
            "SectionHeading", fontSize=13, textColor=SECONDARY, fontName="Helvetica-Bold",
            spaceBefore=14, spaceAfter=8, leading=16
        )
        body_text_style = ParagraphStyle(
            "BodyText", fontSize=9.5, textColor=TEXT_PRIMARY, fontName="Helvetica", leading=15
        )
        bullet_style = ParagraphStyle(
            "BulletItem", fontSize=9, textColor=TEXT_PRIMARY, fontName="Helvetica",
            leading=14, leftIndent=14, bulletIndent=2, spaceAfter=4
        )

        # --- 1. Corporate Header Banner ---
        logo_path = os.path.join(os.path.dirname(__file__), "..", "assets", "ashvance_logo.png")
        logo_flowable = None
        if include_logo and os.path.exists(logo_path):
            try:
                logo_flowable = Image(logo_path, width=1.3 * 72, height=0.65 * 72)
            except Exception:
                logo_flowable = None

        brand_block = [
            Paragraph("<b>ASHVANCE TECH</b>", brand_title_style),
            Paragraph("Smart Interview AI", product_sub_style),
            Paragraph("Innovation for the Future. • Intelligent Hiring. Smarter Interviews.", tagline_style),
        ]

        date_str = datetime.now().strftime("%d %B %Y")
        meta_block = [
            Paragraph("CANDIDATE ASSESSMENT REPORT", ParagraphStyle("HdrBadge", fontSize=8, textColor=PRIMARY, fontName="Helvetica-Bold", alignment=TA_RIGHT)),
            Spacer(1, 2),
            Paragraph(f"Candidate: <b>{_clean_text(candidate_name)}</b>", meta_val_style),
            Paragraph(f"Target Role: <b>{_clean_text(position or 'Software Engineer')}</b>", meta_val_style),
            Paragraph(f"Assessment Date: {date_str}", meta_label_style),
        ]

        if logo_flowable:
            header_table_data = [[logo_flowable, brand_block, meta_block]]
            col_widths = [105, 195, 220]
        else:
            header_table_data = [[brand_block, meta_block]]
            col_widths = [270, 250]

        header_table = Table(header_table_data, colWidths=col_widths)
        header_table.setStyle(TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
        ]))
        story.append(header_table)
        story.append(HRFlowable(width="100%", thickness=2, color=PRIMARY, spaceAfter=14))

        # --- 2. Executive Scorecards Grid ---
        def normalize_score(s):
            if s is None:
                return None
            try:
                val = float(s)
                return val * 10 if val <= 10 else val
            except (ValueError, TypeError):
                return None

        try:
            overall = float(report["overall_score"])
        except (KeyError, ValueError, TypeError):
            overall = None
        tech_norm = normalize_score(report.get("technical_score"))
        comm_norm = normalize_score(report.get("communication_score"))
        problem_solving_score = report.get("problem_solving_score")
        if problem_solving_score is None:
            problem_solving_score = report.get("depth_score")
        prob_norm = normalize_score(problem_solving_score)
        hiring_rec = str(report.get("recommendation") or report.get("verdict") or "Under Review").strip()

        def make_score_box(title, val_str, color, subtitle=""):
            font_sz = 13 if len(str(val_str)) > 10 else 17
            return Table(
                [
                    [Paragraph(f"<b>{_clean_text(title)}</b>", ParagraphStyle("sb_t", fontSize=8, textColor=TEXT_MUTED, alignment=TA_CENTER, leading=10))],
                    [Paragraph(f"<b>{_clean_text(val_str)}</b>", ParagraphStyle("sb_v", fontSize=font_sz, textColor=color, fontName="Helvetica-Bold", alignment=TA_CENTER, leading=font_sz + 3))],
                    [Paragraph(_clean_text(subtitle), ParagraphStyle("sb_s", fontSize=7, textColor=TEXT_MUTED, alignment=TA_CENTER, leading=9))] if subtitle else [""]
                ],
                colWidths=[122]
            )

        score_grid = Table(
            [
                [
                    make_score_box("Overall Score", f"{overall:.0f}/100" if overall is not None else "N/A", _score_color(overall) if overall is not None else TEXT_MUTED, "Weighted Composite"),
                    make_score_box("Technical Depth", f"{tech_norm:.0f}/100" if tech_norm is not None else "N/A", _score_color(tech_norm) if tech_norm is not None else TEXT_MUTED, "Architecture & Code"),
                    make_score_box("Problem Solving", f"{prob_norm:.0f}/100" if prob_norm is not None else "N/A", _score_color(prob_norm) if prob_norm is not None else TEXT_MUTED, "Logic & Trade-offs"),
                    make_score_box("Communication", f"{comm_norm:.0f}/100" if comm_norm is not None else "N/A", _score_color(comm_norm) if comm_norm is not None else TEXT_MUTED, "Clarity & Structure"),
                ]
            ],
            colWidths=[130, 130, 130, 130]
        )
        score_grid.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), SURFACE_LIGHT),
            ("BOX", (0, 0), (-1, -1), 1, BORDER_COLOR),
            ("LINEAFTER", (0, 0), (2, 0), 1, BORDER_COLOR),
            ("ALIGN", (0, 0), (-1, -1), "CENTER"),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 8),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
        ]))
        story.append(score_grid)
        story.append(Spacer(1, 12))

        # --- 3. Executive Performance Summary & 7-Category Breakdown ---
        summary_text = report.get("summary") or report.get("overall_summary") or (
            f"{candidate_name} completed the technical evaluation for the {position} role at ASHVANCE TECH."
        )
        story.append(Paragraph("Executive Performance Summary", section_heading_style))
        story.append(Paragraph(_clean_text(summary_text), body_text_style))
        story.append(Spacer(1, 8))

        cat_scores = report.get("category_scores") or {}
        if isinstance(cat_scores, dict) and cat_scores:
            cat_rows = [[
                Paragraph("<b>Evaluation Category</b>", ParagraphStyle("ch", fontSize=8, textColor=SECONDARY, fontName="Helvetica-Bold")),
                Paragraph("<b>Score (0–100)</b>", ParagraphStyle("ch", fontSize=8, textColor=SECONDARY, fontName="Helvetica-Bold", alignment=TA_RIGHT)),
            ]]
            for k, v in cat_scores.items():
                label = k.replace("_", " ").title()
                cat_rows.append([
                    Paragraph(_clean_text(label), ParagraphStyle("cc", fontSize=8.5, textColor=TEXT_PRIMARY)),
                    Paragraph(f"<b>{float(v):.1f}</b>", ParagraphStyle("cv", fontSize=8.5, textColor=_score_color(float(v)), alignment=TA_RIGHT)),
                ])
            cat_table = Table(cat_rows, colWidths=[380, 140], repeatRows=1)
            cat_table.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), SURFACE_LIGHT),
                ("BOX", (0, 0), (-1, -1), 0.75, BORDER_COLOR),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, BORDER_COLOR),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
            ]))
            story.append(cat_table)
            story.append(Spacer(1, 10))

        # --- 4. Strengths, Technical Skill Gaps & Communication Analysis ---
        strengths = report.get("strengths") or report.get("top_strengths") or []
        weaknesses = report.get("weaknesses") or report.get("growth_areas") or report.get("areas_for_improvement") or []

        story.append(Paragraph("Key Demonstrated Strengths", section_heading_style))
        if strengths:
            for s in strengths:
                story.append(Paragraph(f"• {_clean_text(s)}", bullet_style))
        else:
            story.append(Paragraph("• No specific strengths recorded for this session.", bullet_style))

        story.append(Spacer(1, 6))
        story.append(Paragraph("Targeted Areas for Improvement", section_heading_style))
        if weaknesses:
            for w in weaknesses:
                story.append(Paragraph(f"• {_clean_text(w)}", bullet_style))
        else:
            story.append(Paragraph("• Continue expanding quantitative system benchmarks and STAR delivery.", bullet_style))

        skill_gaps = report.get("technical_skill_gaps") or []
        if skill_gaps:
            story.append(Spacer(1, 6))
            story.append(Paragraph("Technical Skill Gaps", section_heading_style))
            for gap in skill_gaps:
                story.append(Paragraph(f"• {_clean_text(gap)}", bullet_style))

        comm_analysis = report.get("communication_analysis")
        if isinstance(comm_analysis, dict):
            story.append(Spacer(1, 6))
            story.append(Paragraph("Communication Analysis", section_heading_style))
            for key in ("clarity", "structure", "relevance", "technical_explanation"):
                if comm_analysis.get(key):
                    story.append(Paragraph(f"• <b>{key.replace('_', ' ').title()}:</b> {_clean_text(comm_analysis[key])}", bullet_style))
            for tip in (comm_analysis.get("areas_for_improvement") or []):
                story.append(Paragraph(f"• <i>Improvement:</i> {_clean_text(tip)}", bullet_style))

        story.append(Spacer(1, 8))

        # --- 4b. Coding & Problem-Solving Assessment ---
        coding_evals = report.get("coding_evaluations") or []
        if coding_evals:
            story.append(Paragraph("Coding & Problem-Solving Assessment", section_heading_style))
            code_style = ParagraphStyle(
                "CodeBlock",
                fontSize=7.5,
                fontName="Courier",
                textColor=TEXT_PRIMARY,
                backColor=SURFACE_LIGHT,
                leading=10,
                leftIndent=8,
                rightIndent=8,
                spaceBefore=4,
                spaceAfter=6,
            )
            for idx, ce in enumerate(coding_evals, start=1):
                if not isinstance(ce, dict):
                    continue
                p_title = _clean_text(ce.get("problem_title") or f"Coding Problem #{idx}")
                p_lang = _clean_text(str(ce.get("language") or "python").upper())
                p_passed = int(ce.get("passed_cases") or 0)
                p_total = int(ce.get("total_cases") or 0)
                p_failed = int(ce.get("failed_cases") or max(0, p_total - p_passed))
                c_score = ce.get("score")
                score_str = f"{float(c_score):.1f}/100" if c_score is not None else "N/A"
                t_comp = _clean_text(ce.get("time_complexity") or "N/A")
                s_comp = _clean_text(ce.get("space_complexity") or "N/A")
                exec_ms = ce.get("execution_time_ms")
                mem_kb = ce.get("memory_used_kb")
                perf_str = (
                    f"{exec_ms} ms | {mem_kb} KB"
                    if exec_ms is not None and mem_kb is not None
                    else ("N/A" if exec_ms is None else f"{exec_ms} ms")
                )

                summary_rows = [
                    [
                        Paragraph(f"<b>Problem #{idx}: {p_title}</b>", ParagraphStyle("cp_h", fontSize=9, textColor=SECONDARY, fontName="Helvetica-Bold")),
                        Paragraph(f"<b>Score: {score_str}</b>", ParagraphStyle("cp_s", fontSize=9, textColor=_score_color(float(c_score or 0)), fontName="Helvetica-Bold", alignment=TA_RIGHT)),
                    ],
                    [
                        Paragraph(f"<b>Language:</b> {p_lang} &nbsp;|&nbsp; <b>Test Cases:</b> {p_passed} Passed / {p_failed} Failed (Total {p_total})", ParagraphStyle("cp_m", fontSize=8, textColor=TEXT_PRIMARY)),
                        Paragraph(f"<b>Runtime/Mem:</b> {_clean_text(perf_str)}", ParagraphStyle("cp_m2", fontSize=8, textColor=TEXT_MUTED, alignment=TA_RIGHT)),
                    ],
                    [
                        Paragraph(f"<b>Time Complexity:</b> {t_comp} &nbsp;|&nbsp; <b>Space Complexity:</b> {s_comp}", ParagraphStyle("cp_c", fontSize=8, textColor=TEXT_PRIMARY)),
                        Paragraph("", ParagraphStyle("cp_e", fontSize=8)),
                    ],
                ]
                ct = Table(summary_rows, colWidths=[360, 160])
                ct.setStyle(TableStyle([
                    ("BACKGROUND", (0, 0), (-1, 0), SURFACE_LIGHT),
                    ("BOX", (0, 0), (-1, -1), 0.75, BORDER_COLOR),
                    ("INNERGRID", (0, 0), (-1, -1), 0.4, BORDER_COLOR),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ("LEFTPADDING", (0, 0), (-1, -1), 6),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ]))
                story.append(ct)
                story.append(Spacer(1, 4))

                if ce.get("problem_statement"):
                    story.append(Paragraph(f"<b>Problem Statement:</b> {_clean_text(ce['problem_statement'])}", bullet_style))
                if ce.get("algorithm_correctness"):
                    story.append(Paragraph(f"<b>Algorithm Correctness:</b> {_clean_text(ce['algorithm_correctness'])}", bullet_style))
                if ce.get("code_quality"):
                    story.append(Paragraph(f"<b>Code Quality Assessment:</b> {_clean_text(ce['code_quality'])}", bullet_style))
                if ce.get("compile_error"):
                    story.append(Paragraph(f"<b>Compilation Error:</b> {_clean_text(str(ce['compile_error'])[:350])}", bullet_style))
                if ce.get("stderr"):
                    story.append(Paragraph(f"<b>Runtime Error:</b> {_clean_text(str(ce['stderr'])[:350])}", bullet_style))
                if ce.get("strengths"):
                    story.append(Paragraph(f"<b>Coding Strengths:</b> {_clean_text('; '.join(str(x) for x in ce['strengths']))}", bullet_style))
                if ce.get("mistakes_and_missing_edge_cases"):
                    story.append(Paragraph(f"<b>Mistakes &amp; Missing Edge Cases:</b> {_clean_text('; '.join(str(x) for x in ce['mistakes_and_missing_edge_cases']))}", bullet_style))
                if ce.get("expected_approach"):
                    story.append(Paragraph(f"<b>Expected Approach:</b> {_clean_text(ce['expected_approach'])}", bullet_style))
                if ce.get("recommended_practice_questions"):
                    story.append(Paragraph(f"<b>Recommended Coding Practice:</b> {_clean_text(', '.join(str(x) for x in ce['recommended_practice_questions']))}", bullet_style))

                src_code = str(ce.get("source_code") or "").strip()
                if src_code:
                    story.append(Paragraph("<b>Candidate Submitted Solution:</b>", bullet_style))
                    escaped_code = html.escape(src_code[:2200]).replace("\n", "<br/>").replace(" ", "&nbsp;")
                    story.append(Paragraph(escaped_code, code_style))

                opt_code = str(ce.get("optimized_solution") or "").strip()
                if opt_code:
                    story.append(Paragraph("<b>Suggested Optimized Solution:</b>", bullet_style))
                    escaped_opt = html.escape(opt_code[:1600]).replace("\n", "<br/>").replace(" ", "&nbsp;")
                    story.append(Paragraph(escaped_opt, code_style))

                story.append(Spacer(1, 8))

        # --- 5. Personalized Improvement Plan & 7/30-Day Preparation Roadmap ---
        pers_plan = report.get("personalized_improvement_plan") or []
        if pers_plan:
            story.append(Paragraph("Personalized Improvement Plan", section_heading_style))
            for item in pers_plan[:6]:
                if isinstance(item, dict):
                    w = _clean_text(item.get("weakness") or "Focus Area")
                    why = _clean_text(item.get("why_it_matters") or "")
                    learn = _clean_text(item.get("what_to_learn") or "")
                    ex = _clean_text(item.get("practical_exercise") or "")
                    res = _clean_text(item.get("resource") or "")
                    line = f"<b>{w}</b> — {why} <b>Learn:</b> {learn}"
                    if ex:
                        line += f" <b>Exercise:</b> {ex}"
                    if res:
                        line += f" <i>(Resource: {res})</i>"
                    story.append(Paragraph(f"• {line}", bullet_style))

        r7 = report.get("roadmap_7_day") or []
        r30 = report.get("roadmap_30_day") or []
        if r7 or r30:
            story.append(Paragraph("7-Day & 30-Day Preparation Roadmap", section_heading_style))
            for step in r7:
                story.append(Paragraph(f"• <b>[7-Day]</b> {_clean_text(step)}", bullet_style))
            for step in r30:
                story.append(Paragraph(f"• <b>[30-Day]</b> {_clean_text(step)}", bullet_style))
            story.append(Spacer(1, 8))

        rec_qs = report.get("recommended_interview_questions") or []
        if rec_qs:
            story.append(Paragraph("Recommended Practice Questions", section_heading_style))
            for rq in rec_qs[:5]:
                if isinstance(rq, dict):
                    story.append(Paragraph(f"• <b>Q:</b> {_clean_text(rq.get('question'))}<br/><i>Model Answer:</i> {_clean_text(rq.get('expected_answer'))}", bullet_style))
            story.append(Spacer(1, 8))

        # --- 6. Question-Wise Evaluation & Evidence Breakdown ---
        q_evals = report.get("question_wise_evaluation") or []
        if q_evals:
            story.append(Paragraph("Question-Wise Detailed Evaluation", section_heading_style))
            for idx, qe in enumerate(q_evals[:12], start=1):
                if not isinstance(qe, dict):
                    continue
                sc = qe.get("score", "")
                block = (
                    f"<b>Q{idx} (Score: {_clean_text(sc)}/10):</b> {_clean_text(str(qe.get('question', ''))[:240])}<br/>"
                    f"<b>Your Answer:</b> {_clean_text(str(qe.get('candidate_answer', ''))[:280])}<br/>"
                    f"<b>What Was Good:</b> {_clean_text(qe.get('what_was_good', ''))}<br/>"
                    f"<b>Missing / Expected:</b> {_clean_text(qe.get('what_was_missing', ''))} — {_clean_text(qe.get('expected_answer', ''))}<br/>"
                    f"<b>Improved Sample Answer:</b> <i>{_clean_text(qe.get('improved_sample_answer', ''))}</i>"
                )
                story.append(Paragraph(block, ParagraphStyle("qeval", fontSize=8.5, textColor=TEXT_PRIMARY, leading=12, spaceAfter=6)))
            story.append(Spacer(1, 8))

        answered_records = [r for r in (records or []) if r.get("answer")]
        if answered_records and not q_evals:
            story.append(Paragraph("Interview Question & Evidence Breakdown", section_heading_style))
            qa_rows = [[
                Paragraph("<b>#</b>", ParagraphStyle("qh", fontSize=8, textColor=SECONDARY, fontName="Helvetica-Bold")),
                Paragraph("<b>Question & Candidate Evidence</b>", ParagraphStyle("qh", fontSize=8, textColor=SECONDARY, fontName="Helvetica-Bold")),
                Paragraph("<b>Scores</b>", ParagraphStyle("qh", fontSize=8, textColor=SECONDARY, fontName="Helvetica-Bold", alignment=TA_RIGHT)),
            ]]
            for rec in answered_records[:15]:
                q_num = rec.get("question_order", "")
                q_txt = _clean_text(str(rec.get("question", ""))[:220])
                a_txt = _clean_text(str(rec.get("answer", ""))[:260])
                fb_txt = _clean_text(str(rec.get("feedback", ""))[:180])
                sc = f"T:{rec.get('technical_score') or 0:.1f} C:{rec.get('clarity_score') or 0:.1f}<br/>D:{rec.get('depth_score') or 0:.1f} M:{rec.get('communication_score') or 0:.1f}"
                cell_html = f"<b>Q:</b> {q_txt}<br/><b>A:</b> {a_txt}"
                if fb_txt:
                    cell_html += f"<br/><i>Note: {fb_txt}</i>"
                qa_rows.append([
                    Paragraph(str(q_num), ParagraphStyle("qc", fontSize=8, textColor=TEXT_MUTED)),
                    Paragraph(cell_html, ParagraphStyle("qc", fontSize=8, textColor=TEXT_PRIMARY, leading=11)),
                    Paragraph(sc, ParagraphStyle("qs", fontSize=7.5, textColor=TEXT_MUTED, alignment=TA_RIGHT, leading=10)),
                ])
            qa_table = Table(qa_rows, colWidths=[24, 406, 90], repeatRows=1)
            qa_table.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), SURFACE_LIGHT),
                ("BOX", (0, 0), (-1, -1), 0.75, BORDER_COLOR),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, BORDER_COLOR),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
            ]))
            story.append(qa_table)
            story.append(Spacer(1, 10))

        # --- 7. Advisory Recommendation Seal ---
        verdict_text = report.get("verdict_reason") or report.get("recommendation_reason") or (
            f"Advisory AI assessment recommendation: {hiring_rec}. Final hiring decisions remain subject to human panel review."
        )
        seal_table = Table(
            [
                [
                    Paragraph("<b>Advisory Recommendation:</b>", ParagraphStyle("v_lbl", fontSize=9, textColor=TEXT_MUTED, fontName="Helvetica")),
                    Paragraph(f"<b>{_clean_text(hiring_rec.upper())}</b> — {_clean_text(verdict_text)}", ParagraphStyle("v_txt", fontSize=9.5, textColor=SECONDARY, fontName="Helvetica-Bold"))
                ]
            ],
            colWidths=[135, 385]
        )
        seal_table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), SURFACE_LIGHT),
            ("BOX", (0, 0), (-1, -1), 1, BORDER_COLOR),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 8),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
            ("LEFTPADDING", (0, 0), (-1, -1), 10),
            ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ]))
        story.append(KeepTogether([seal_table, Spacer(1, 14)]))

        # --- 8. Corporate Footer ---
        footer_text = (
            "<b>ASHVANCE TECH</b> • Smart Interview AI Platform • Innovation for the Future.<br/>"
            "© ASHVANCE TECH. All rights reserved. • Advisory assessment intended to support human review."
        )
        story.append(HRFlowable(width="100%", thickness=1, color=BORDER_COLOR, spaceAfter=8))
        story.append(Paragraph(footer_text, ParagraphStyle("DocFooter", fontSize=7.5, textColor=TEXT_MUTED, alignment=TA_CENTER, leading=11)))

        doc.build(story)
        buffer.seek(0)
        return buffer.getvalue()

    try:
        return _build_pdf(include_logo=True)
    except Exception:
        return _build_pdf(include_logo=False)
