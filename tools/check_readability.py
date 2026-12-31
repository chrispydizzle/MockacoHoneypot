"""Compute Flesch-Kincaid Reading Ease and Grade Level for Markdown documents."""

from __future__ import annotations

import re
import sys
from pathlib import Path


def count_syllables(word: str) -> int:
    word = re.sub(r"[^a-z]", "", word.lower())
    if not word:
        return 0
    if len(word) <= 3:
        return 1
    word = re.sub(r"(?:[^laeiouy]es|ed|[^laeiouy]e)$", "", word)
    word = re.sub(r"^y", "", word)
    groups = re.findall(r"[aeiouy]{1,2}", word)
    return max(1, len(groups))


def extract_prose(markdown: str) -> str:
    # Strip fenced code blocks and inline code/URLs so prose readability is measured cleanly
    text = re.sub(r"```[\s\S]*?```", "", markdown)
    text = re.sub(r"`[^`]+`", "code", text)
    text = re.sub(r"https?://\S+", "link", text)
    lines: list[str] = []
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or stripped.startswith("|"):
            continue
        stripped = re.sub(r"^(?:[-*+]|\d+\.)\s+", "", stripped)
        stripped = re.sub(r"[*_~]", "", stripped)
        if stripped and stripped[-1] not in ".!?":
            stripped += "."
        lines.append(stripped)
    return " ".join(lines)


def score_text(text: str) -> dict[str, float | int]:
    sentences = [s.strip() for s in re.split(r"[.!?]+", text) if re.search(r"[A-Za-z]", s)]
    words = re.findall(r"[A-Za-z]+(?:'[A-Za-z]+)?", text)
    syllables = sum(count_syllables(w) for w in words)
    n_sent = max(1, len(sentences))
    n_words = max(1, len(words))
    asl = n_words / n_sent
    asw = syllables / n_words
    reading_ease = 206.835 - 1.015 * asl - 84.6 * asw
    grade_level = 0.39 * asl + 11.8 * asw - 15.59
    return {
        "sentences": len(sentences),
        "words": len(words),
        "syllables": syllables,
        "avg_sentence_len": round(asl, 2),
        "avg_syllables_per_word": round(asw, 2),
        "flesch_reading_ease": round(reading_ease, 2),
        "fk_grade_level": round(grade_level, 2),
    }


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python tools/check_readability.py <path-to-markdown>")
        return 2
    path = Path(sys.argv[1])
    raw = path.read_text(encoding="utf-8")
    prose = extract_prose(raw)
    result = score_text(prose)
    for k, v in result.items():
        print(f"{k}: {v}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
