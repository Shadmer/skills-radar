"""Write offline distributions from an allowlist. Only release builds need Python 3.10+."""
import argparse
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import urllib.request
import tempfile
import zipfile


ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("version")
parser.add_argument("windows_node", nargs="?")
parser.add_argument("--full", action="store_true", help="Require a .NET SDK and build all desktop packages available here")
args = parser.parse_args()
VERSION = args.version
OUT = ROOT / "dist" / "packages" / VERSION
MANIFEST = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
EPOCH = 946684800  # 2000-01-01. Fixed timestamps for reproducible archives.

if VERSION != MANIFEST["version"] or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", VERSION):
    raise ValueError("Invalid version")
if OUT.resolve() != OUT:
    raise ValueError("Unexpected output link")


def read(path):
    source = ROOT / path
    if not source.resolve().is_relative_to(ROOT) or source.resolve() != source or not source.is_file():
        raise ValueError(f"Unexpected release input {path}")
    return source.read_bytes()


def licenses(cli):
    parts = []
    packages = json.loads(read("package-lock.json"))["packages"]
    for folder, info in sorted(packages.items()):
        if not folder or info.get("dev"):
            continue
        if cli and folder not in {"node_modules/yaml", "node_modules/smol-toml"}:
            continue
        files = sorted(f for f in (ROOT / folder).iterdir() if f.name.lower().startswith(("license", "licence", "copying")))
        if not files:
            raise ValueError(f"Missing license for {folder}")
        parts.append(f"{folder} · {info['version']} · {info.get('license', '')}")
        parts.extend(read(f).decode("utf-8", "replace") for f in files if f.is_file())
    return "\n\n".join(parts).encode("utf-8")


def contents(platform):
    cli = platform == "linux-cli"
    launchers = {
        "windows": ["start-radar.cmd", "stop-radar.cmd", "radar-ctl.mjs", "radar-process.mjs", "radar.cmd"],
        "linux": ["start-radar.sh", "radar"],
        "desktop": ["start-radar.sh", "radar", "radar-ctl.mjs", "radar-process.mjs"],
        "linux-cli": ["radar"],
    }
    meta = {k: MANIFEST[k] for k in ("name", "version", "type", "private", "engines")}
    files = {
        "package.json": json.dumps(meta, indent=2).encode("utf-8"),
        "radar.config.json": read("radar.config.example.json"),
        "dist/server/server/cli.js": read("dist/runtime/cli.js"),
        "LICENSE": read("LICENSE"),
        "THIRD-PARTY-NOTICES.txt": licenses(cli),
        "README.md": read("scripts/linux-cli.md" if cli else "scripts/distribution.md"),
    }
    for helper in ("kit-curator", "library-care"):
        for name in ("SKILL.md", "agents/openai.yaml"):
            skill = f"resources/skills/{helper}/{name}"
            files[skill] = read(skill)
    guide = "resources/skills/kit-curator/references/format.md"
    files[guide] = read(guide)
    if platform in ("windows", "desktop"):
        files["dist/server/shared/catalogSchema.js"] = read("dist/server/shared/catalogSchema.js")
    if not cli:
        files["dist/server/server/index.js"] = read("dist/runtime/index.js")
        web = ROOT / "dist" / "web"
        for path in ["index.html", "manifest.webmanifest", "favicon.svg", "favicon.ico"]:
            files["dist/web/" + path] = read(web / path)
        for path in sorted((web / "assets").iterdir()):
            if path.suffix not in {".js", ".css"} or not re.fullmatch(r"[\w-]+\.(js|css)", path.name):
                raise ValueError(f"Unexpected web asset {path.name}")
            files["dist/web/assets/" + path.name] = read(path)
    for name in launchers[platform]:
        key = "launcher/" + name
        raw = read(key).replace(b"\r\n", b"\n")
        files[key] = raw.replace(b"\n", b"\r\n") if name.endswith((".cmd", ".vbs")) else raw
    for name in (
        "README.md", "library/skills/inspect-layout/SKILL.md", "library/skills/inspect-layout/agents/openai.yaml",
        "library/skills/project-check/SKILL.md", "library/skills/project-check/agents/openai.yaml",
        "library/skills/project-check/references/check.md", "project/index.html", "project/README.md",
    ):
        path = "examples/starter/" + name
        files[path] = read(path)
    return files


def portable(executable):
    node = Path(executable).resolve(strict=True)
    if sys.platform != "win32" or node.name.lower() != "node.exe":
        raise ValueError("Portable requires a Windows Node.js installation")
    system = Path(os.environ["SystemRoot"])
    powershell = system / "System32/WindowsPowerShell/v1.0/powershell.exe"
    verify = (
        "$s = Get-AuthenticodeSignature -LiteralPath $env:RADAR_NODE_EXE; "
        "if ($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch 'CN=OpenJS Foundation(,|$)') {exit 1}"
    )
    subprocess.run([powershell, "-NoProfile", "-NonInteractive", "-Command", verify],
                   env={**os.environ, "PSModulePath": str(powershell.parent / "Modules"),
                        "RADAR_NODE_EXE": str(node)}, check=True)
    if subprocess.check_output([node, "-p", "process.arch"], text=True).strip() != "x64":
        raise ValueError("Unexpected portable architecture")
    files = contents("windows")
    files["runtime/node.exe"] = node.read_bytes()
    files["runtime/LICENSE"] = (node.parent / "LICENSE").read_bytes()
    files["runtime/VERSION"] = subprocess.check_output([node, "--version"]).strip() + b"\n"
    files["README.md"] = read("scripts/windows-portable.md")
    publish_launcher("win-x64", files)
    return files


def find_dotnet():
    local = Path.home() / ".dotnet" / ("dotnet.exe" if sys.platform == "win32" else "dotnet")
    for candidate in (shutil.which("dotnet"), local):
        if not candidate or not Path(candidate).is_file():
            continue
        try:
            result = subprocess.run([candidate, "--version"], cwd=ROOT, capture_output=True, timeout=15)
        except (OSError, subprocess.TimeoutExpired):
            continue
        sdk = re.match(rb"^(\d+)\.\d+\.\d+", result.stdout.strip())
        if result.returncode == 0 and sdk and int(sdk[1]) >= 10:
            return str(candidate)
    return None


DOTNET = find_dotnet()


def publish_launcher(rid, files):
    """Publish the self-contained single-file launcher for one runtime identifier."""
    if not DOTNET:
        raise ValueError("Building the desktop launcher needs the .NET SDK (dotnet)")
    project = ROOT / "launcher" / "SkillsRadar.Launcher" / "SkillsRadar.Launcher.csproj"
    read("launcher/SkillsRadar.Launcher/Program.cs")
    read("web/public/favicon.ico")
    name = "SkillsRadar.exe" if rid.startswith("win") else "SkillsRadar"
    with tempfile.TemporaryDirectory(prefix="radar launcher ") as tmp:
        subprocess.run([DOTNET, "publish", str(project), "--disable-build-servers", "-c", "Release", "-r", rid, "--self-contained", "true",
                        "-p:PublishSingleFile=true", "-p:Version=" + VERSION, "-o", tmp, "--nologo"],
                       cwd=ROOT, check=True, stdout=sys.stderr)
        files[name] = Path(tmp, name).read_bytes()
    # Include the notices for the exact .NET runtime embedded into this launcher.
    assets = json.loads((project.parent / "obj/project.assets.json").read_text(encoding="utf-8-sig"))
    package = "microsoft.netcore.app.runtime." + rid
    frameworks = assets["project"]["frameworks"].values()
    runtime = next(dep for fw in frameworks for dep in fw.get("downloadDependencies", [])
                   if dep["name"].lower() == package)
    version = runtime["version"].strip("[]").split(",")[0]
    folders = [Path(base, package, version) for base in assets["packageFolders"]]
    folder = next(path for path in folders if path.is_dir())
    for notice in ("LICENSE.TXT", "THIRD-PARTY-NOTICES.TXT"):
        files["THIRD-PARTY-NOTICES.txt"] += b"\n\n.NET " + version.encode("ascii") + b"\n" + (folder / notice).read_bytes()


# Official Node.js bundled into the Linux and macOS desktop packages. Keep in sync with the tested Node 24 line.
NODE_VERSION = "24.22.3"
NODE_DIST = f"https://nodejs.org/dist/v{NODE_VERSION}"
NODE_CACHE = ROOT / "dist" / "node-cache" / f"v{NODE_VERSION}"
# Pinned from https://nodejs.org/dist/v24.22.3/SHASUMS256.txt. Never trust a checksum from the writable cache.
NODE_ARCHIVES = {
    "linux-x64": "061ec3e3062115705b56b51fa9cc330ab50d34b6969387d4e4b1a50c6809acc2",
    "linux-arm64": "261af2af250dfd7e9f25cf151d1b2713a0adf8f10a9ad116c4947f68627affe8",
    "osx-x64": "977614af0504c81045e7fd85596dbca0e5f951b96681516dadafedcca8c447f7",
    "osx-arm64": "ff6e17d4874b76d272212b908cc020d6e815fba5a6c7eaaa06add725840307fd",
}


def download(url):
    with urllib.request.urlopen(url, timeout=120) as response:
        return response.read()


def bundled_node(rid):
    """Return (node binary, LICENSE) from the official Node.js archive after checking SHA-256."""
    name = f"node-v{NODE_VERSION}-{rid.replace('osx-', 'darwin-')}.tar.gz"
    expected = NODE_ARCHIVES[rid]
    archive_path = NODE_CACHE / name
    if archive_path.resolve() != archive_path or (archive_path.exists() and archive_path.stat().st_nlink != 1):
        raise ValueError("Unsafe Node.js cache path")
    NODE_CACHE.mkdir(parents=True, exist_ok=True)
    data = archive_path.read_bytes() if archive_path.is_file() else b""
    if hashlib.sha256(data).hexdigest() != expected:
        data = download(f"{NODE_DIST}/{name}")
        if hashlib.sha256(data).hexdigest() != expected:
            raise ValueError(f"SHA-256 mismatch for {name}")
        archive_path.write_bytes(data)
    root = name.removesuffix(".tar.gz")
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
        node = archive.extractfile(f"{root}/bin/node")
        license_file = archive.extractfile(f"{root}/LICENSE")
        if node is None or license_file is None:
            raise ValueError(f"Unexpected layout in {name}")
        return node.read(), license_file.read()


def desktop(rid):
    files = contents("desktop")
    publish_launcher(rid, files)
    files["runtime/bin/node"], files["runtime/LICENSE"] = bundled_node(rid)
    files["runtime/VERSION"] = f"v{NODE_VERSION}\n".encode("ascii")
    files["README.md"] = read("scripts/macos-portable.md" if rid.startswith("osx") else "scripts/linux-portable.md")
    return files


def zip_bytes(prefix, files):
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as archive:
        for path, data in sorted(files.items()):
            info = zipfile.ZipInfo(prefix + "/" + path, (2000, 1, 1, 0, 0, 0))
            archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED)
    return output.getvalue()


def tar_bytes(prefix, files):
    output = io.BytesIO()
    with gzip.GzipFile(fileobj=output, mode="wb", mtime=EPOCH) as zipped:
        with tarfile.open(fileobj=zipped, mode="w") as archive:
            for path, data in sorted(files.items()):
                info = tarfile.TarInfo(prefix + "/" + path)
                info.size = len(data)
                executable = path in ("SkillsRadar", "runtime/bin/node", "launcher/start-radar.sh", "launcher/radar")
                info.mode = 0o755 if executable else 0o644
                info.mtime = EPOCH
                archive.addfile(info, io.BytesIO(data))
    return output.getvalue()


def build_archive(target, staging):
    prefix = f"skills-radar-{VERSION}-{target}"
    if target == "windows-portable-x64":
        bundle = portable(args.windows_node)
    elif target.startswith(("macos-", "linux-")) and target != "linux-cli":
        rid = ("osx-" if target.startswith("macos-") else "linux-") + target.split("-", 1)[1]
        bundle = desktop(rid)
    else:
        bundle = contents(target)
    windows = target.startswith("windows")
    archive_name = prefix + (".zip" if windows else ".tar.gz")
    binary = (zip_bytes if windows else tar_bytes)(prefix, bundle)
    (staging / archive_name).write_bytes(binary)
    print(f"{archive_name}  {len(binary):,} bytes", flush=True)
    return hashlib.sha256(binary).hexdigest() + "  " + archive_name


targets = ["linux", "linux-cli"]
if DOTNET:
    if args.windows_node:
        targets.append("windows-portable-x64")
    targets += ["linux-x64", "linux-arm64", "macos-x64", "macos-arm64"]
elif args.full:
    sys.exit("Desktop packages require .NET SDK 10 or later. Check dotnet --version in the project directory.")
elif any(OUT.glob(f"skills-radar-{VERSION}-*64.*")):
    sys.exit("Desktop packages exist here. Use .NET SDK 10+ to rebuild them together.")
else:
    print("No .NET SDK 10+ found. Building compact Linux packages only.", file=sys.stderr)

# A failed restore or download must leave the previous archives and their manifest intact.
OUT.parent.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(prefix=".staging-", dir=OUT.parent) as tmp:
    staging = Path(tmp)
    hashes = [build_archive(target, staging) for target in targets]
    archives = sorted(staging.iterdir())
    sums = staging / "SHA256SUMS"
    sums.write_bytes(("\n".join(hashes) + "\n").encode("ascii"))
    OUT.mkdir(exist_ok=True)
    for file in [*archives, sums]:
        path = OUT / file.name
        if path.resolve() != path or (path.exists() and path.stat().st_nlink != 1):
            raise ValueError("Unsafe output file")
        file.replace(path)
