"""Exercise each extracted package, without installing anything or scanning the user's library."""
from hashlib import sha256
import json
import os
import platform as host
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import tarfile
import tempfile
import zipfile


ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", VERSION):
    raise ValueError("Invalid version")
OUT = ROOT / "dist" / "packages" / VERSION
HOST_OS = {"darwin": "macos", "linux": "linux", "win32": "windows-portable"}.get(sys.platform)
HOST_CPU = {"amd64": "x64", "x86_64": "x64", "arm64": "arm64", "aarch64": "arm64"}.get(host.machine().lower())
NATIVE = f"{HOST_OS}-{HOST_CPU}"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def write(target, name, data, mode):
    parts = PurePosixPath(name).parts
    require(len(parts) > 1 and parts[0] == target.name and ".." not in parts, "Bad archive path")
    require(":" not in name and "\\" not in name, "Bad archive name")
    path = target.joinpath(*parts[1:])
    require(path.resolve().is_relative_to(target), "Path escaped temporary directory")
    require(not {"radar.local.json", "node_modules", ".git", ".agents", "tmp", "tests"}.intersection(parts), "Private file")
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("xb") as file:
        file.write(data)
    if mode is not None and parts[1] == "launcher" and (name.endswith(".sh") or name.endswith("/launcher/radar")):
        require(mode == 0o755 and b"\r" not in data and data.startswith(b"#!/bin/sh"), "Bad POSIX launcher")
        path.chmod(mode)
    if mode is not None and len(parts) == 2 and parts[1] == "SkillsRadar":
        require(mode == 0o755 and (data[:4] == b"\x7fELF" or data[:4] in MACHO), "Bad desktop launcher")
        path.chmod(mode)
    if mode is not None and len(parts) == 4 and parts[1] == "runtime" and parts[2] == "bin" and parts[3] == "node":
        require(mode == 0o755 and (data[:4] == b"\x7fELF" or data[:4] in MACHO), "Bad bundled Node.js")
        path.chmod(mode)


MACHO = {b"\xcf\xfa\xed\xfe", b"\xfe\xed\xfa\xcf"}


def unpack(file, target):
    if file.suffix == ".zip":
        with zipfile.ZipFile(file) as package:
            require(package.testzip() is None, "Damaged zip")
            for name in package.namelist():
                write(target, name, package.read(name), None)
    else:
        with tarfile.open(file) as package:
            for entry in package:
                require(entry.isfile(), "Unexpected member type")
                write(target, entry.name, package.extractfile(entry).read(), entry.mode)


def check_demo(folder):
    cli = folder / "dist/server/server/cli.js"

    def run(*args):
        data = subprocess.check_output(["node", cli, "--demo", *args, "--json"], cwd=folder.parent, timeout=30)
        return json.loads(data)

    summary = run("summary")
    counts = summary["counts"]
    require(counts["skills"] == counts["scenarios"] == 1 and sum(counts.values()) == 2, "Mixed libraries")
    require(summary["demo"] and not summary["warnings"], "Demo warnings")
    item = run("show", "project-check")["results"][0]
    require("SKILL.md" in item["command"] and item["skills"] == ["inspect-layout"], "Demo links")
    require(item.get("scenarioMode") == "task" and item.get("category") == "Проекты", "Demo mode or category")
    steps = item.get("scenarioSteps")
    require(item.get("scenarioWhen") and isinstance(steps, list) and len(steps) == 3
            and all(isinstance(step, str) and step.strip() for step in steps), "Incomplete demo scenario")
    project = folder / "examples/starter/project"
    require(str(project) in item["command"], "Wrong task path")
    require((project / "index.html").is_file() and not (project / "start.html").exists()
            and "start.html" in (project / "README.md").read_text("utf-8"), "Missing demo discrepancy")


def check(name, folder):
    desktop = name not in ("linux", "linux-cli")
    if desktop:
        require(re.search(rb"\.NET \d+\.\d+\.\d+\n", (folder / "THIRD-PARTY-NOTICES.txt").read_bytes()),
                "Missing runtime notices")
        for module in ("radar-ctl.mjs", "radar-process.mjs"):
            require((folder / "launcher" / module).is_file(), f"Missing {module}")
        require((folder / "dist/server/shared/catalogSchema.js").is_file(), "Missing catalog schema")
    if name == "windows-portable-x64":
        require((folder / "runtime/LICENSE").stat().st_size > 1000, "Missing Node license")
        require((folder / "SkillsRadar.exe").read_bytes()[:2] == b"MZ", "Missing Windows executable")
    elif name.startswith(("linux-x64", "linux-arm64", "macos-")):
        launcher = (folder / "SkillsRadar").read_bytes()
        machine = 0x3E if name == "linux-x64" else 0xB7 if name == "linux-arm64" else 0x01000007 if name == "macos-x64" else 0x0100000C
        if launcher[:4] == b"\x7fELF":
            require(name.startswith("linux-") and int.from_bytes(launcher[18:20], "little") == machine, "Wrong launcher architecture")
        else:
            order = "little" if launcher[:4] == b"\xcf\xfa\xed\xfe" else "big"
            require(name.startswith("macos-") and launcher[:4] in MACHO
                    and int.from_bytes(launcher[4:8], order) == machine, "Wrong launcher architecture")
        node = (folder / "runtime/bin/node").read_bytes()
        if node[:4] == b"\x7fELF":
            require(name.startswith("linux-") and int.from_bytes(node[18:20], "little") == machine, "Wrong bundled Node.js architecture")
        else:
            order = "little" if node[:4] == b"\xcf\xfa\xed\xfe" else "big"
            require(name.startswith("macos-") and node[:4] in MACHO
                    and int.from_bytes(node[4:8], order) == machine, "Wrong bundled Node.js architecture")
        require((folder / "runtime/LICENSE").stat().st_size > 1000, "Missing Node license")
        require(re.fullmatch(rb"v\d+\.\d+\.\d+\n", (folder / "runtime/VERSION").read_bytes()), "Missing Node version")
        require({p.relative_to(folder).as_posix() for p in (folder / "runtime").rglob("*") if p.is_file()}
                == {"runtime/bin/node", "runtime/LICENSE", "runtime/VERSION"}, "Unexpected runtime files")
    else:
        require(not (folder / "runtime").exists(), "Unexpected runtime in compact package")
    helpers = folder / "resources/skills"
    expected = {"kit-curator/references/format.md"}
    for helper in ("kit-curator", "library-care"):
        expected.update({f"{helper}/SKILL.md", f"{helper}/agents/openai.yaml"})
        text = (helpers / helper / "SKILL.md").read_text("utf-8")
        require(f"name: {helper}\n" in text and "radar-type: radar" in text, "Missing helper marker")
    require({p.relative_to(helpers).as_posix() for p in helpers.rglob("*") if p.is_file()} == expected,
            "Missing or unexpected Radar helper files")
    require((folder / "radar.config.json").read_bytes() == (ROOT / "radar.config.example.json").read_bytes(), "Local settings leak")
    sample = folder / "test library"
    kit = sample / "kits" / "demo"
    skill = sample / "skills" / "sample"
    config = json.loads((folder / "radar.config.json").read_text(encoding="utf-8"))
    for key, path in config["paths"].items():
        config["paths"][key] = str(sample / path.removeprefix("~/.agents/")) if key != "globalAgentsDir" else str(sample)
    for harness in config["harnesses"].values():
        harness["enabled"] = False
    (folder / "radar.local.json").write_text(json.dumps(config), encoding="utf-8")

    def run(*cmd):
        return subprocess.check_output(cmd, cwd=folder.parent, text=True, encoding="utf-8", timeout=30)

    check_demo(folder)
    cli = folder / "dist/server/server/cli.js"
    require(run("node", cli, "--version").strip() == VERSION, "Version mismatch")
    counts = json.loads(run("node", cli, "summary", "--json"))["counts"]
    require(not sample.exists() and not counts["skills"] and not counts["scenarios"], "Changed empty profile")
    kit.mkdir(parents=True)
    skill.mkdir(parents=True)
    (kit / "KIT.md").write_text("# Пример\n\nТест.", encoding="utf-8")
    (kit / "SKILLS.md").write_text("В общей библиотеке доступны `sample`.", encoding="utf-8")
    (skill / "SKILL.md").write_text("---\nname: sample\ndescription: Check\n---\n", encoding="utf-8")
    scenario = sample / "skills" / "design" / "interface-check"
    (scenario / "references").mkdir(parents=True)
    (scenario / "references" / "steps.md").write_text("# Пример", encoding="utf-8")
    (scenario / "SKILL.md").write_text(
        "---\nname: interface-check\ndescription: Review\nmetadata:\n"
        "  radar-type: scenario\n  radar-skills: sample\n---\n", encoding="utf-8")

    def snapshot():
        return {p: (p.stat().st_mtime_ns, sha256(p.read_bytes()).digest()) if p.is_file() else None
                for p in sample.rglob("*")}

    original = snapshot()
    row = json.loads(run("node", cli, "show", "interface-check", "--json"))["results"][0]
    require(row["group"] == "scenarios" and row["command"] == "$interface-check" and row["skills"] == ["sample"],
            "Invalid scenario")
    require(not row.get("scenarioMode") and not row.get("scenarioSteps") and not row.get("scenarioWhen"),
            "Unexpected defaults for a legacy scenario")
    require(json.loads(run("node", cli, "scenarios", "--mode", "setup", "--json"))["results"] == [],
            "Unmarked scenario matched a mode filter")
    item = json.loads(run("node", cli, "show", "demo", "--json"))["results"][0]
    require(item["skills"] == ["sample"] and "KIT.md" in item["command"], "Missing command or dependency")
    require(json.loads(run("node", cli, "skills", "--json"))["results"][0]["command"] == "$sample", "Invalid skill")
    if (name.startswith("linux") or name.startswith("macos-")) and (sys.platform != "win32" or os.environ.get("RADAR_TEST_POSIX") == "1"):
        command = ["sh", f"{folder.name}/launcher/radar"] if sys.platform == "win32" else [folder / "launcher/radar"]
        if not desktop or name == NATIVE:
            require(run(*command, "--version").strip() == VERSION, "Launcher failed")
            require(json.loads(run(*command, "--demo", "show", "project-check", "--json"))["demo"],
                    "CLI launcher lost demo mode")
            require(json.loads(run(*command, "show", "interface-check", "--json"))["results"][0] == row,
                    "CLI launcher resolved a different library")
        for script in (folder / "launcher").iterdir():
            if script.suffix == ".sh" or script.name == "radar":
                run("sh", "-n", f"{folder.name}/launcher/{script.name}")
    if name == NATIVE:
        subprocess.run(["node", ROOT / "scripts/check-portable.mjs", folder, VERSION], cwd=folder.parent,
                       check=True, timeout=90)
    if name == "linux-cli":
        require(b'--mode setup' in (folder / "README.md").read_bytes(), "Missing CLI instructions")
        require(not (folder / "dist/web").exists(), "Web UI in CLI-only package")
        require(not (folder / "dist/server/server/index.js").exists(), "Server in CLI-only package")
    else:
        run("node", ROOT / "scripts/check-runtime.mjs", folder, VERSION,
            "cross" if desktop and name != NATIVE else "native")
    require(snapshot() == original, "Library changed during scan")


lines = (OUT / "SHA256SUMS").read_text().splitlines()
sums = {line[66:]: line[:64] for line in lines}
targets = ("linux", "linux-cli")
if len(sums) > 2 or "--full" in sys.argv:
    targets += ("linux-x64", "linux-arm64", "macos-x64", "macos-arm64")
    if NATIVE == "windows-portable-x64" or f"skills-radar-{VERSION}-windows-portable-x64.zip" in sums:
        targets += ("windows-portable-x64",)
    if "--full" in sys.argv:
        require(NATIVE in targets, f"No native check available for {NATIVE}")
require(len(lines) == len(sums) == len(targets), "Unexpected distribution manifest")
with tempfile.TemporaryDirectory(prefix="radar package ") as temp:
    for platform in targets:
        prefix = f"skills-radar-{VERSION}-{platform}"
        archive = OUT / (prefix + (".zip" if platform.startswith("windows") else ".tar.gz"))
        require(sha256(archive.read_bytes()).hexdigest() == sums[archive.name], "Checksum mismatch")
        root = Path(temp).resolve() / prefix
        unpack(archive, root)
        check(platform, root)
        print(f"OK {platform}" + (" (native launcher tested)" if platform == NATIVE else ""))
