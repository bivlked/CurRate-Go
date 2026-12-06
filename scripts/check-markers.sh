#!/usr/bin/env bash
# check-markers.sh <base> [head]    # коммиты base..head и добавленные ими строки
# check-markers.sh --text <метка>   # текст со stdin (заголовок и описание PR)
#
# Падает, если в сообщениях коммитов, в добавленных строках или в тексте PR
# есть запрещённая метка: название генератора текста или трейлер соавтора.
# Список меток один и живёт только здесь.
#
# Строка, которой правда нужно написать метку (как строка MARKERS ниже),
# помечается тегом allow-markers и пропускается проверкой содержимого.
# На сообщения коммитов тег не действует.
set -uo pipefail

MARKERS='generated with|claude|anthropic|\bcodex\b|chatgpt|openai|gpt-[0-9]|copilot|gemini|\bbard\b|\bai.(assist|generat|audit|tool)|large language model|\bllm\b|myai-[a-z0-9]{4}'  # allow-markers
ALLOW_TAG='allow-markers'

usage() {
    echo "usage: $0 <base-ref> [head-ref]" >&2
    echo "       $0 --text <label>" >&2
    exit 2
}

fix_hint() {
    echo "Уберите метку. Если строка обязана её содержать, добавьте в строку тег ${ALLOW_TAG}." >&2
}

if [ "${1:-}" = "--text" ]; then
    label="${2:-}"
    [ -n "$label" ] || usage
    text="$(cat)" || { echo "не удалось прочитать stdin" >&2; exit 1; }
    hits="$(printf '%s\n' "$text" | grep -v -- "$ALLOW_TAG" | grep -inE "$MARKERS" || true)"
    if [ -n "$hits" ]; then
        echo "$label: запрещённая метка:" >&2
        printf '%s\n' "$hits" >&2
        fix_hint
        exit 1
    fi
    echo "$label: меток нет."
    exit 0
fi

base="${1:-}"
head_ref="${2:-HEAD}"
[ -n "$base" ] || usage

tmp="$(mktemp -d)" || { echo "не удалось создать временную папку" >&2; exit 1; }
trap 'rm -rf "$tmp"' EXIT
bad=0

# Список коммитов собирается заранее: при чтении через подстановку процесса
# ошибка git не видна, и проверка «проходит», не посмотрев ни одного коммита.
if ! shas="$(git rev-list "$base..$head_ref")"; then
    echo "не удалось получить коммиты $base..$head_ref" >&2
    exit 1
fi

while read -r sha; do
    [ -n "$sha" ] || continue
    case "$(git log -1 --format='%ae' "$sha")" in
        *dependabot*|*github-actions*) continue ;;  # у ботов свои трейлеры
    esac
    msg="$(git log -1 --format='%B' "$sha")"
    hit="$(printf '%s' "$msg" | grep -inE "$MARKERS" || true)"
    if [ -n "$hit" ]; then
        echo "коммит ${sha:0:7}: запрещённая метка:" >&2
        printf '%s\n' "$hit" >&2
        bad=1
    fi
    trailer="$(printf '%s' "$msg" | grep -inE '\bco-authored-by\b' || true)"
    if [ -n "$trailer" ]; then
        echo "коммит ${sha:0:7}: трейлер соавтора:" >&2
        printf '%s\n' "$trailer" >&2
        bad=1
    fi
done <<< "$shas"

# Три точки: с двумя всё, что поменялось в base после ответвления,
# выглядело бы добавленным в этой ветке.
if ! git diff "$base...$head_ref" --unified=0 -- . > "$tmp/raw"; then
    echo "не удалось построить diff $base...$head_ref" >&2
    exit 1
fi
grep '^+' "$tmp/raw" | grep -v '^+++' > "$tmp/added" || true
skipped="$(grep -c -- "$ALLOW_TAG" "$tmp/added" || true)"
echo "проверка содержимого: строк добавлено $(wc -l < "$tmp/added"), с тегом ${ALLOW_TAG}: ${skipped:-0}"

hits="$(grep -v -- "$ALLOW_TAG" "$tmp/added" | grep -inE "$MARKERS" || true)"
if [ -n "$hits" ]; then
    echo "добавленные строки: запрещённая метка:" >&2
    printf '%s\n' "$hits" >&2
    bad=1
fi

if [ "$bad" -ne 0 ]; then
    fix_hint
    exit 1
fi
echo "Меток нет в $base..$head_ref (коммиты и добавленные строки)."
