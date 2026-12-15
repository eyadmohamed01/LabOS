"""Write a test protocol page from JUnit XML results.

Called by scripts/test.sh after the frontend and backend test runs. Uses only the
standard library so it runs in the backend image without extra packages.
"""

import argparse
import re
import xml.etree.ElementTree as ET
from pathlib import Path


def escape(text: str) -> str:
    """Make text safe for a Markdown table cell in an MDX page."""
    text = " ".join(str(text).split())
    for char, entity in {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "{": "&#123;",
        "}": "&#125;",
        "|": "&#124;",
        "`": "'",
    }.items():
        text = text.replace(char, entity)
    return text


def read_results(paths: list[Path], prefix: str = "") -> list[dict] | None:
    """Return one entry per test case, or None when the suite produced no report."""
    results = []
    found = False
    for path in sorted(paths):
        if not path.is_file() or path.stat().st_size == 0:
            continue
        try:
            root = ET.parse(path).getroot()
        except ET.ParseError:
            continue
        found = True
        # Node names every case "test"; its report file is named after the test file instead.
        fallback = path.stem.removeprefix(prefix) + ".test.mjs" if prefix else path.stem
        results += read_cases(root, fallback)
    return results if found else None


def read_cases(root: ET.Element, fallback: str) -> list[dict]:
    results = []
    for case in root.iter("testcase"):
        failure = case.find("failure")
        if failure is None:
            failure = case.find("error")
        if failure is not None:
            status = "failed"
            text_lines = (failure.text or "").strip().splitlines()
            message = failure.get("message") or (text_lines[0] if text_lines else "")
        elif case.find("skipped") is not None:
            status, message = "skipped", ""
        else:
            status, message = "passed", ""

        group = case.get("file") or case.get("classname") or ""
        group = Path(group).name if "/" in group else group
        if not group or group == "test":
            group = fallback
        results.append(
            {
                "group": group,
                "name": case.get("name", ""),
                "time": float(case.get("time") or 0),
                "status": status,
                "message": message,
            }
        )
    return results


def checklist_items(path: Path) -> list[str]:
    if not path.is_file():
        return []
    items = []
    for line in path.read_text(encoding="utf-8").splitlines():
        match = re.match(r"^\d+\.\s+(.+)$", line.strip())
        if match:
            items.append(match.group(1))
    return items


ICONS = {"passed": "✅ passed", "failed": "❌ failed", "skipped": "⏭️ skipped"}


def suite_section(title: str, command: str, results: list[dict] | None) -> list[str]:
    lines = [f"### {title}", "", f"Command: `{command}`", ""]
    if results is None:
        lines += ["❌ **Not run.** The suite did not produce a report. See the terminal output.", ""]
        return lines
    if not results:
        lines += ["No test cases were found.", ""]
        return lines

    lines += ["| File | Test | Result |", "| --- | --- | --- |"]
    for result in results:
        lines.append(
            f"| {escape(result['group'])} | {escape(result['name'])} | {ICONS[result['status']]} |"
        )
    lines.append("")

    failed = [result for result in results if result["status"] == "failed"]
    if failed:
        lines += ["**Failures**", ""]
        for result in failed:
            lines.append(f"- {escape(result['name'])}: {escape(result['message'] or 'no message')}")
        lines.append("")
    return lines


def summary_row(title: str, results: list[dict] | None) -> str:
    if results is None:
        return f"| {title} | – | – | – | – | ❌ not run |"
    counts = {status: sum(1 for r in results if r["status"] == status) for status in ICONS}
    duration = sum(r["time"] for r in results)
    outcome = "❌ failed" if counts["failed"] else "✅ passed"
    return (
        f"| {title} | {counts['passed']} | {counts['failed']} | {counts['skipped']} "
        f"| {duration:.1f} s | {outcome} |"
    )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--frontend", type=Path, nargs="*", default=[])
    parser.add_argument("--backend", type=Path, required=True)
    parser.add_argument("--checklist", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--date", required=True, help="Local date and time, e.g. 2026-12-15 14:30")
    parser.add_argument("--epoch", type=int, required=True)
    parser.add_argument("--tester", required=True)
    parser.add_argument("--branch", required=True)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--dirty", action="store_true")
    args = parser.parse_args()

    frontend = read_results(args.frontend, prefix="frontend-")
    backend = read_results([args.backend])
    suites = [frontend, backend]
    all_passed = all(s is not None and not any(r["status"] == "failed" for r in s) for s in suites)

    commit = f"`{args.commit}`" + (" with uncommitted changes" if args.dirty else "")
    lines = [
        "---",
        f"title: Test protocol {args.date}",
        f"sidebar_label: {args.date}",
        # Negative timestamp, so the newest protocol is listed first.
        f"sidebar_position: {-args.epoch}",
        "---",
        "",
        f"# Test protocol {args.date}",
        "",
        "Written automatically by `make test`.",
        "",
        "| | |",
        "| --- | --- |",
        f"| Run by | {escape(args.tester)} |",
        f"| Branch | `{escape(args.branch)}` |",
        f"| Commit | {commit} |",
        f"| Automated tests | {'✅ all passed' if all_passed else '❌ failures, see below'} |",
        "",
        "## Automated tests",
        "",
        "| Suite | Passed | Failed | Skipped | Duration | Result |",
        "| --- | --- | --- | --- | --- | --- |",
        summary_row("Frontend (Node test runner)", frontend),
        summary_row("Backend (pytest)", backend),
        "",
        *suite_section("Frontend", "node --test tests/*.test.mjs", frontend),
        *suite_section("Backend", "pytest", backend),
        "## What to check in the app",
        "",
        "The automated tests cover the logic, not the running app. "
        "To confirm the app works, open it with `make dev` and check:",
        "",
    ]
    items = checklist_items(args.checklist)
    for number, item in enumerate(items, start=1):
        lines.append(f"{number}. {escape(item)}")
    if not items:
        lines.append("See the [checklist](../checklist.md).")
    lines.append("")

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    main()
