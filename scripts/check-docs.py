#!/usr/bin/env python3
"""Проверка документации без сети.

1. Относительные ссылки во всех отслеживаемых git файлах .md: файл существует,
   якорь (#...) совпадает с заголовком или id в целевом документе.
2. Длинное и среднее тире (U+2014, U+2013) в отслеживаемых текстовых файлах.
   В проекте пишем только дефис-минус.

Запуск из корня репозитория: python scripts/check-docs.py
Код выхода 1, если нашлась хотя бы одна проблема.
"""
import os
import re
import subprocess
import sys
import urllib.parse

# Сгенерированный код Wails: его не правят руками.
SKIP_DASH_PREFIXES = ("frontend/wailsjs/",)
DASHES = re.compile("[\u2013\u2014]")


def tracked(*patterns):
    out = subprocess.run(
        ["git", "-c", "core.quotepath=false", "ls-files", "-z", *patterns],
        capture_output=True, check=True,
    ).stdout.decode("utf-8")
    return [f for f in out.split("\0") if f and os.path.isfile(f)]


def read(path):
    with open(path, encoding="utf-8") as fh:
        return fh.read().replace("\r\n", "\n")


def strip_code(text, inline=True):
    """Строки документа без блоков кода и `инлайн-кода`: ссылки там не ссылки.

    inline=False оставляет текст инлайн-кода (без кавычек): в заголовке он
    входит в якорь, «## `go test`» даёт #go-test.
    """
    out, fence = [], False
    for line in text.split("\n"):
        if re.match(r"^\s*(```|~~~)", line):
            fence = not fence
            out.append("")
            continue
        if fence:
            out.append("")
        elif inline:
            out.append(re.sub(r"`[^`]*`", "", line))
        else:
            out.append(line.replace("`", ""))
    return out


def slug(heading):
    """Якорь заголовка так, как его строит GitHub."""
    h = re.sub(r"<[^>]+>", "", heading)
    h = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", h)
    h = h.strip().lower()
    h = "".join(c for c in h if c.isalnum() or c in "-_ ")
    return h.replace(" ", "-")


_anchors = {}


def anchors(path):
    if path not in _anchors:
        text = read(path)
        found, seen = set(), {}
        prev = ""
        for line in strip_code(text, inline=False):
            heading = None
            m = re.match(r"^(#{1,6})\s+(.*?)\s*#*\s*$", line)
            if m:
                heading = m.group(2)
            elif re.match(r"^ {0,3}(=+|-+)\s*$", line) and prev.strip() and not prev.lstrip().startswith(("#", "-", "*", "+", ">", "|")):
                # Setext: строка текста, под ней === или ---
                heading = prev.strip()
            prev = line
            if heading is not None:
                base = slug(heading)
                n = seen.get(base, 0)
                seen[base] = n + 1
                found.add(base if n == 0 else f"{base}-{n}")
        found.update(re.findall(r'(?:name|id)="([^"]+)"', text))
        _anchors[path] = found
    return _anchors[path]


def check_links(files):
    problems = []
    for f in files:
        for no, line in enumerate(strip_code(read(f)), 1):
            targets = re.findall(r'\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)', line)
            targets += re.findall(r"^\s*\[[^\]]+\]:\s*<?([^\s>]+)>?", line)
            targets += re.findall(r'(?:src|href|srcset)="([^"]+)"', line)
            for target in targets:
                if re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I):
                    continue  # внешние ссылки проверяет links.yml по расписанию
                path, _, anchor = target.partition("#")
                path = urllib.parse.unquote(path)
                if path:
                    if path.startswith("/"):
                        full = os.path.normpath(path.lstrip("/"))
                    else:
                        full = os.path.normpath(os.path.join(os.path.dirname(f), path))
                    if not os.path.exists(full):
                        problems.append(f"{f}:{no}: нет файла: {target}")
                        continue
                else:
                    full = f
                if anchor and full.endswith(".md"):
                    if urllib.parse.unquote(anchor).lower() not in anchors(full):
                        problems.append(f"{f}:{no}: нет якоря: {target}")
    return problems


def check_dashes(files):
    problems = []
    for f in files:
        if f.startswith(SKIP_DASH_PREFIXES):
            continue
        try:
            text = read(f)
        except UnicodeDecodeError:
            continue  # двоичный файл
        for no, line in enumerate(text.split("\n"), 1):
            if DASHES.search(line):
                problems.append(f"{f}:{no}: тире вместо дефиса: {line.strip()[:80]}")
    return problems


def main():
    md = tracked("*.md")
    links = check_links(md)
    dashes = check_dashes(tracked())
    for p in links + dashes:
        print(p)
    print(f"ссылки: {len(md)} файлов .md, проблем {len(links)}; тире: проблем {len(dashes)}")
    return 1 if links or dashes else 0


if __name__ == "__main__":
    sys.exit(main())
