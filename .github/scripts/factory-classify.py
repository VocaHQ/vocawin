#!/usr/bin/env python3
"""Software-factory lane classifier for Dependabot PRs (stdlib only).

Reads one JSON object describing a PR and prints a lane decision:

    {"author": ..., "ecosystem": ..., "update_type": ...,
     "dependencies": [...], "files": [{"filename": ..., "status": ...}],
     "mode": "dry-run" | "assisted" | "auto"}

The policy is read from .github/automation-policy.yml (--policy) when given:
trusted authors, manual dependencies, red paths, and the green file
allowlists all come from that file, so the reviewed policy — not constants
in this script — decides lanes. Built-in defaults (used by --self-test)
mirror the shipped policy and exist only so the script is testable alone.

Lanes:
  green   automatable once armed (confined npm dev-only patch/minor bumps)
  yellow  maintainer approval required, then automatable (all cargo bumps
          while the Cargo audit is red on main, production npm deps, majors,
          anything unrecognised)
  red     manual deliberate PR only
  ignored not a trusted author; the factory does not touch the PR

Safety defaults: anything unrecognised is yellow, manual dependencies and
red paths are red, and majors or unknown update types are never green. This
script never merges; the workflow decides what to do with the lane, and
only in assisted/auto modes (see automation-policy.yml).
"""

import argparse
import fnmatch
import json
import re
import sys

DEFAULT_POLICY = {
    "trusted_authors": ["dependabot[bot]"],
    "manual_dependencies": ["ort"],
    "red_paths": [
        "src/**",
        "src-tauri/src/**",
        "src-tauri/capabilities/**",
        "src-tauri/icons/**",
        "src-tauri/windows/**",
        "src-tauri/build.rs",
        "src-tauri/Cargo.toml",
        "src-tauri/tauri.conf.json",
        ".github/automation-policy.yml",
        ".github/scripts/**",
        ".github/workflows/factory.yml",
        ".github/workflows/factory-post.yml",
        ".github/workflows/windows-ci.yml",
        ".github/workflows/windows-alpha-release.yml",
        ".github/workflows/nightly.yml",
        ".github/workflows/cargo-audit.yml",
        ".github/workflows/deploy-pages.yml",
        ".github/CODEOWNERS",
        ".github/dependabot.yml",
    ],
    "green_files": {
        "npm": ["package.json", "package-lock.json"],
    },
    # Production npm dependencies that must never go green (yellow instead).
    "green_excluded_dependencies": {
        "npm": ["@tauri-apps/api"],
    },
}

# Only these Dependabot update types may ever reach the green lane. Anything
# else (major, unknown, missing, tooling updates) is yellow at best.
GREEN_UPDATE_TYPES = {
    "version-update:semver-patch",
    "version-update:semver-minor",
}


def _matches(path, patterns):
    return any(fnmatch.fnmatchcase(path, p) for p in patterns)


def parse_policy_text(text):
    """Parse the parts of automation-policy.yml the classifier consumes.

    Deliberately tiny and indentation-based (stdlib has no YAML parser):
    it understands the shipped file's shape — top-level keys, two-space
    lane keys, and dash lists — and ignores everything else (comments,
    required_checks, prose). Failing to recognise the file shape raises
    ValueError via missing sections in load_policy, never silently
    falling back to permissive defaults.
    """
    policy = {
        "trusted_authors": [],
        "manual_dependencies": [],
        "red_paths": [],
        "green_files": {},
        "green_excluded_dependencies": {},
    }
    top = lane = sub = eco = None
    for raw in text.splitlines():
        line = raw.split("#", 1)[0].rstrip()
        if not line.strip():
            continue
        item = re.match(r"^(\s*)- (.+)$", line)
        if item:
            value = item.group(2).strip().strip('"').strip("'")
            if top == "trusted_authors":
                policy["trusted_authors"].append(value)
            elif top == "manual_dependencies":
                policy["manual_dependencies"].append(value)
            elif top == "lanes" and lane == "red" and sub == "paths":
                policy["red_paths"].append(value)
            elif top == "lanes" and lane == "green" and sub == "allowed_files" and eco:
                policy["green_files"].setdefault(eco, []).append(value)
            elif top == "lanes" and lane == "green" and sub == "excluded_dependencies" and eco:
                policy["green_excluded_dependencies"].setdefault(eco, []).append(value.lower())
            continue
        key = re.match(r"^(\s*)([\w-]+):\s*$", line)
        if key:
            indent, name = len(key.group(1)), key.group(2)
            if indent == 0:
                top, lane, sub, eco = name, None, None, None
            elif top == "lanes" and indent == 2:
                lane, sub, eco = name, None, None
            elif top == "lanes" and lane == "green" and sub in ("allowed_files", "excluded_dependencies") and indent == 6:
                eco = name
            elif top == "lanes" and indent == 4:
                sub = name
    return policy


def load_policy(path):
    with open(path, encoding="utf-8") as fh:
        policy = parse_policy_text(fh.read())
    missing = [k for k in ("trusted_authors", "manual_dependencies", "red_paths", "green_files")
               if not policy[k]]
    if missing or not policy["green_files"]:
        raise ValueError(f"policy {path} is missing or empty sections: {', '.join(missing)}")
    policy["manual_dependencies"] = [d.lower() for d in policy["manual_dependencies"]]
    return policy


def classify(pr, policy=None):
    policy = policy or DEFAULT_POLICY
    reasons = []
    author = pr.get("author", "")
    if author not in policy["trusted_authors"]:
        return "ignored", [f"author {author!r} is not a trusted factory author"]

    files = pr.get("files") or []
    paths = [f.get("filename", "") for f in files]
    deps = [d.strip().lower() for d in pr.get("dependencies") or [] if d.strip()]
    manual_set = {d.lower() for d in policy["manual_dependencies"]}
    manual = [d for d in deps if d in manual_set]
    ecosystem = (pr.get("ecosystem") or "").strip()
    # Dependabot's metadata ecosystem names differ from the policy's:
    # fetch-metadata reports "github_actions" (v3 package-ecosystem) and
    # "actions" (v2 dependency-ecosystem). Normalize separators and map
    # the short alias so all forms land on the policy's "github-actions".
    ecosystem = ecosystem.replace("_", "-")
    ecosystem = {"actions": "github-actions"}.get(ecosystem, ecosystem)
    update_type = pr.get("update_type") or ""

    red_hits = [p for p in paths if _matches(p, policy["red_paths"])]
    if red_hits:
        reasons.append(f"touches red-lane path(s): {', '.join(sorted(red_hits))}")
    if manual:
        reasons.append(
            f"bumps deliberately pinned dependenc(ies): {', '.join(sorted(manual))} "
            "(policy manual_dependencies: manual bumps only)"
        )
    if reasons:
        return "red", reasons

    # Cargo is yellow at best while the audit is red on main (20 RUSTSEC
    # advisories, Dec 2026; see automation-policy.yml). These are production
    # Tauri/Rust dependencies, and a bump must never be green until a reviewed
    # policy change re-admits cargo after the audit has gone green on main.
    # This check sits ahead of the green allowlist on purpose.
    if ecosystem == "cargo":
        return "yellow", [
            "cargo bump: production Tauri/Rust dependency, and `cargo audit` "
            "is red on main today (20 RUSTSEC advisories, Dec 2026), so cargo "
            "is yellow at best until the audit is green on main; needs a "
            "maintainer to check the upstream notes and the audit result"
        ]

    excluded = {d.lower() for d in (policy.get("green_excluded_dependencies") or {}).get(ecosystem, [])}
    excluded_hits = [d for d in deps if d in excluded]
    if excluded_hits:
        return "yellow", [
            f"bumps production dependenc(ies) excluded from the green lane: "
            f"{', '.join(sorted(excluded_hits))} "
            "(policy green excluded_dependencies: maintainer approval required)"
        ]

    green_files = policy["green_files"]
    if ecosystem not in green_files:
        return "yellow", [f"ecosystem {ecosystem!r} is not green-listed; defaulting to yellow"]

    if update_type not in GREEN_UPDATE_TYPES:
        return "yellow", [
            f"update type {update_type or '(missing)'!r} is not a known patch/minor bump; "
            "only known patch/minor updates may go green"
        ]

    if not files:
        return "yellow", ["no changed files reported; refusing to guess"]

    unmodified = [f"{f.get('filename')} ({f.get('status')})" for f in files
                  if f.get("status") != "modified"]
    if unmodified:
        return "yellow", [
            "non-modified file(s) (added/removed/renamed): "
            + ", ".join(sorted(unmodified))
        ]

    allowed = green_files[ecosystem]
    outside = [p for p in paths if not _matches(p, allowed)]
    if outside:
        return "yellow", [
            f"file(s) outside the {ecosystem} green allowlist: {', '.join(sorted(outside))}"
        ]

    return "green", [
        f"{ecosystem} bump by a trusted bot, confined to allowlisted "
        f"file(s) ({', '.join(sorted(paths))}), update type {update_type}"
    ]


def markdown(pr, lane, reasons):
    mode = pr.get("mode") or "dry-run"
    title = {
        "green": "🟢 Software factory: **green lane**",
        "yellow": "🟡 Software factory: **yellow lane** (maintainer approval required)",
        "red": "🔴 Software factory: **red lane** (manual PR only, never automatic)",
        "ignored": "Software factory: ignored",
    }[lane]
    action = (
        "Dry-run mode: this decision is recorded for review only; "
        "nothing was merged or queued by the factory."
        if mode == "dry-run"
        else "See .github/automation-policy.yml for what happens next in this lane."
    )
    body = "\n".join(
        [
            "<!-- software-factory -->",
            f"## {title}",
            "",
            *[f"- {r}" for r in reasons],
            "",
            f"Mode: `{mode}` · Policy: `.github/automation-policy.yml` · "
            "Classifier: `.github/scripts/factory-classify.py`",
            "",
            action,
            "",
        ]
    )
    return body


def self_test():
    npm_files = [
        {"filename": "package.json", "status": "modified"},
        {"filename": "package-lock.json", "status": "modified"},
    ]
    lock_only = [{"filename": "package-lock.json", "status": "modified"}]
    cargo_lock = [{"filename": "src-tauri/Cargo.lock", "status": "modified"}]
    cases = [
        # (name, pr, expected lane)
        ("npm dev vite green",
         {"author": "dependabot[bot]", "ecosystem": "npm",
          "update_type": "version-update:semver-patch",
          "dependencies": ["vite"], "files": npm_files}, "green"),
        ("npm dev transitive source-map-js green",
         {"author": "dependabot[bot]", "ecosystem": "npm",
          "update_type": "version-update:semver-patch",
          "dependencies": ["source-map-js"], "files": lock_only}, "green"),
        ("npm dev minor green",
         {"author": "dependabot[bot]", "ecosystem": "npm",
          "update_type": "version-update:semver-minor",
          "dependencies": ["typescript"], "files": npm_files}, "green"),
        ("npm production dep yellow",
         {"author": "dependabot[bot]", "ecosystem": "npm",
          "update_type": "version-update:semver-minor",
          "dependencies": ["@tauri-apps/api"], "files": npm_files}, "yellow"),
        ("npm major yellow",
         {"author": "dependabot[bot]", "ecosystem": "npm",
          "update_type": "version-update:semver-major",
          "dependencies": ["vite"], "files": npm_files}, "yellow"),
        ("npm unknown update type yellow",
         {"author": "dependabot[bot]", "ecosystem": "npm",
          "update_type": "",
          "dependencies": ["vite"], "files": npm_files}, "yellow"),
        ("npm added file yellow",
         {"author": "dependabot[bot]", "ecosystem": "npm",
          "update_type": "version-update:semver-patch",
          "dependencies": ["vite"],
          "files": [{"filename": "package.json", "status": "added"}]}, "yellow"),
        ("npm outside allowlist yellow",
         {"author": "dependabot[bot]", "ecosystem": "npm",
          "update_type": "version-update:semver-patch",
          "dependencies": ["vite"],
          "files": [{"filename": "web/index.html", "status": "modified"}]}, "yellow"),
        ("cargo lockfile yellow",
         {"author": "dependabot[bot]", "ecosystem": "cargo",
          "update_type": "version-update:semver-patch",
          "dependencies": ["rustls"], "files": cargo_lock}, "yellow"),
        ("cargo minor yellow",
         {"author": "dependabot[bot]", "ecosystem": "cargo",
          "update_type": "version-update:semver-minor",
          "dependencies": ["cookie"], "files": cargo_lock}, "yellow"),
        ("cargo manifest red",
         {"author": "dependabot[bot]", "ecosystem": "cargo",
          "update_type": "version-update:semver-patch",
          "dependencies": ["rustls"],
          "files": cargo_lock + [{"filename": "src-tauri/Cargo.toml", "status": "modified"}]}, "red"),
        ("cargo manual ort red",
         {"author": "dependabot[bot]", "ecosystem": "cargo",
          "update_type": "version-update:semver-patch",
          "dependencies": ["ort"], "files": cargo_lock}, "red"),
        ("factory itself red",
         {"author": "dependabot[bot]", "ecosystem": "npm",
          "update_type": "version-update:semver-minor",
          "dependencies": ["vite"],
          "files": [{"filename": ".github/workflows/factory.yml", "status": "modified"}]}, "red"),
        ("release workflow red",
         {"author": "dependabot[bot]", "ecosystem": "cargo",
          "update_type": "version-update:semver-patch",
          "dependencies": ["rustls"],
          "files": [{"filename": ".github/workflows/windows-alpha-release.yml", "status": "modified"}]}, "red"),
        ("app source red",
         {"author": "dependabot[bot]", "ecosystem": "npm",
          "update_type": "version-update:semver-patch",
          "dependencies": ["vite"],
          "files": [{"filename": "src/main.ts", "status": "modified"}]}, "red"),
        ("rust source red",
         {"author": "dependabot[bot]", "ecosystem": "cargo",
          "update_type": "version-update:semver-patch",
          "dependencies": ["rustls"],
          "files": [{"filename": "src-tauri/src/lib.rs", "status": "modified"}]}, "red"),
        ("nsis installer surface red",
         {"author": "dependabot[bot]", "ecosystem": "cargo",
          "update_type": "version-update:semver-patch",
          "dependencies": ["rustls"],
          "files": [{"filename": "src-tauri/windows/nsis-hooks.nsh", "status": "modified"}]}, "red"),
        ("github_actions underscore yellow",
         {"author": "dependabot[bot]", "ecosystem": "github_actions",
          "update_type": "version-update:semver-patch",
          "dependencies": ["actions/checkout"],
          "files": [{"filename": ".github/workflows/issue-welcome.yml", "status": "modified"}]}, "yellow"),
        ("actions alias yellow",
         {"author": "dependabot[bot]", "ecosystem": "actions",
          "update_type": "version-update:semver-patch",
          "dependencies": ["actions/checkout"],
          "files": [{"filename": ".github/workflows/issue-welcome.yml", "status": "modified"}]}, "yellow"),
        ("unknown ecosystem yellow",
         {"author": "dependabot[bot]", "ecosystem": "gomod",
          "update_type": "version-update:semver-patch",
          "dependencies": ["example.com/x"], "files": lock_only}, "yellow"),
        ("human ignored",
         {"author": "Mr-Sunglasses", "ecosystem": "npm",
          "update_type": "version-update:semver-patch",
          "dependencies": ["vite"], "files": npm_files}, "ignored"),
    ]
    failures = []
    for name, pr, expected in cases:
        lane, _ = classify(pr)
        status = "ok" if lane == expected else "FAIL"
        print(f"{status}: {name} -> {lane} (expected {expected})")
        if lane != expected:
            failures.append(name)

    # The shipped policy must be parseable and must actually drive decisions:
    # a synthetic policy that manual-pins a crate and excludes a production
    # npm dep has to turn those bumps red/yellow respectively, proving
    # classify() reads policy instead of baked-in constants.
    sample = """
trusted_authors:
  - "dependabot[bot]"
manual_dependencies:
  - "somepin"
lanes:
  green:
    allowed_files:
      npm:
        - "package.json"
        - "package-lock.json"
    excluded_dependencies:
      npm:
        - "@tauri-apps/api"
  red:
    paths:
      - "src/**"
"""
    parsed = parse_policy_text(sample)
    policy_ok = (
        parsed["trusted_authors"] == ["dependabot[bot]"]
        and parsed["manual_dependencies"] == ["somepin"]
        and parsed["red_paths"] == ["src/**"]
        and parsed["green_files"] == {"npm": ["package.json", "package-lock.json"]}
        and parsed["green_excluded_dependencies"] == {"npm": ["@tauri-apps/api"]}
    )
    lane, _ = classify(
        {"author": "dependabot[bot]", "ecosystem": "cargo",
         "update_type": "version-update:semver-patch",
         "dependencies": ["somepin"],
         "files": [{"filename": "src-tauri/Cargo.lock", "status": "modified"}]},
        policy=parsed,
    )
    policy_lane_ok = lane == "red"
    lane2, _ = classify(
        {"author": "dependabot[bot]", "ecosystem": "npm",
         "update_type": "version-update:semver-patch",
         "dependencies": ["@tauri-apps/api"],
         "files": [{"filename": "package-lock.json", "status": "modified"}]},
        policy=parsed,
    )
    policy_lane2_ok = lane2 == "yellow"
    print(f"{'ok' if policy_ok else 'FAIL'}: policy parser extracts shipped-policy shape")
    print(f"{'ok' if policy_lane_ok else 'FAIL'}: policy manual_dependencies drives red lane")
    print(f"{'ok' if policy_lane2_ok else 'FAIL'}: policy excluded_dependencies drives yellow lane")
    if not (policy_ok and policy_lane_ok and policy_lane2_ok):
        failures.append("policy")

    if failures:
        print(f"self-test FAILED: {', '.join(failures)}", file=sys.stderr)
        return 1
    print("self-test passed")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", help="JSON file describing the PR")
    parser.add_argument("--policy", help="automation-policy.yml to classify by")
    parser.add_argument("--markdown-out", help="also write the PR comment body here")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        return self_test()

    with open(args.input, encoding="utf-8") as fh:
        pr = json.load(fh)
    policy = load_policy(args.policy) if args.policy else DEFAULT_POLICY
    lane, reasons = classify(pr, policy=policy)
    print(json.dumps({"lane": lane, "reasons": reasons}))
    if args.markdown_out:
        with open(args.markdown_out, "w", encoding="utf-8") as fh:
            fh.write(markdown(pr, lane, reasons))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
