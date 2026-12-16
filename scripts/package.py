"""Write offline distributions from an allowlist. Only release builds need Python 3.10+."""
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
VERSION = sys.argv[1]
OUT = ROOT / "dist" / "packages" / VERSION
MANIFEST = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
EPOCH = 946684800  # 2000-01-01. Fixed timestamps for reproducible archives.

if VERSION != MANIFEST["version"] or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", VERSION):
    raise ValueError("Invalid version")
if OUT.resolve() != OUT:
    raise ValueError("Unexpected output link")
OUT.mkdir(parents=True, exist_ok=True)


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
        "windows": ["start-radar.cmd", "stop-radar.cmd", "radar-ctl.mjs", "radar.cmd"],
        "linux": ["start-radar.sh", "radar"],
        "desktop": ["start-radar.sh", "radar", "radar-ctl.mjs"],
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
    for name in ("SKILL.md", "agents/openai.yaml", "references/format.md"):
        skill = "resources/skills/radar-library/" + name
        files[skill] = read(skill)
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
    files["SkillsRadar.exe"] = publish_launcher("win-x64")
    return files


def find_dotnet():
    found = shutil.which("dotnet")
    if found:
        return found
    local = Path.home() / ".dotnet" / ("dotnet.exe" if sys.platform == "win32" else "dotnet")
    return str(local) if local.is_file() else None


DOTNET = find_dotnet()


def publish_launcher(rid):
    """Publish the self-contained single-file launcher for one runtime identifier."""
    if not DOTNET:
        raise ValueError("Building the desktop launcher needs the .NET SDK (dotnet)")
    project = ROOT / "launcher" / "SkillsRadar.Launcher" / "SkillsRadar.Launcher.csproj"
    read("launcher/SkillsRadar.Launcher/Program.cs")
    read("web/public/favicon.ico")
    name = "SkillsRadar.exe" if rid.startswith("win") else "SkillsRadar"
    with tempfile.TemporaryDirectory(prefix="radar launcher ") as tmp:
        subprocess.run([DOTNET, "publish", str(project), "-c", "Release", "-r", rid, "--self-contained", "true",
                        "-p:PublishSingleFile=true", "-p:Version=" + VERSION, "-o", tmp, "--nologo"],
                       cwd=ROOT, check=True, stdout=sys.stderr)
        return Path(tmp, name).read_bytes()


# Official Node.js bundled into the Linux and macOS desktop packages. Keep in sync with the tested Node 24 line.
NODE_VERSION = "24.22.3"
NODE_DIST = f"https://nodejs.org/dist/v{NODE_VERSION}"
NODE_CACHE = ROOT / "dist" / "node-cache" / f"v{NODE_VERSION}"
NODE_ARCHIVES = {
    "linux-x64": "linux-x64",
    "linux-arm64": "linux-arm64",
    "osx-x64": "darwin-x64",
    "osx-arm64": "darwin-arm64",
}
_node_sums = None


def download(url):
    with urllib.request.urlopen(url, timeout=120) as response:
        return response.read()


def bundled_node(rid):
    """Return (node binary, LICENSE) from the official Node.js archive after checking SHA-256."""
    global _node_sums
    name = f"node-v{NODE_VERSION}-{NODE_ARCHIVES[rid]}.tar.gz"
    NODE_CACHE.mkdir(parents=True, exist_ok=True)
    if _node_sums is None:
        sums_path = NODE_CACHE / "SHASUMS256.txt"
        if not sums_path.is_file():
            sums_path.write_bytes(download(f"{NODE_DIST}/SHASUMS256.txt"))
        _node_sums = {}
        for line in sums_path.read_text(encoding="ascii").splitlines():
            parts = line.split()
            if len(parts) == 2:
                _node_sums[parts[1]] = parts[0]
    expected = _node_sums.get(name)
    if not expected or not re.fullmatch(r"[0-9a-f]{64}", expected):
        raise ValueError(f"No SHA-256 for {name}")
    archive_path = NODE_CACHE / name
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
    files["SkillsRadar"] = publish_launcher(rid)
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


def save(name, data):
    path = OUT / name
    if path.resolve() != path or (path.exists() and path.stat().st_nlink != 1):
        raise ValueError("Unsafe output file")
    path.write_bytes(data)


hashes = []
targets = ["linux", "linux-cli"]
if len(sys.argv) > 2:
    targets.append("windows-portable-x64")
if DOTNET:
    targets += ["linux-x64", "linux-arm64", "macos-x64", "macos-arm64"]
else:
    print("Skipping Linux and macOS desktop packages: the .NET SDK (dotnet) was not found.", file=sys.stderr)
for target in targets:
    prefix = f"skills-radar-{VERSION}-{target}"
    if target == "windows-portable-x64":
        bundle = portable(sys.argv[2])
    elif target.startswith(("macos-", "linux-")) and target != "linux-cli":
        rid = ("osx-" if target.startswith("macos-") else "linux-") + target.split("-", 1)[1]
        bundle = desktop(rid)
    else:
        bundle = contents(target)
    windows = target.startswith("windows")
    archive_name = prefix + (".zip" if windows else ".tar.gz")
    binary = (zip_bytes if windows else tar_bytes)(prefix, bundle)
    save(archive_name, binary)
    hashes.append(hashlib.sha256(binary).hexdigest() + "  " + archive_name)
    print(f"{archive_name}  {len(binary):,} bytes")
save("SHA256SUMS", ("\n".join(hashes) + "\n").encode("ascii"))
