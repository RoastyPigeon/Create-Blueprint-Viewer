# SPDX-License-Identifier: GPL-3.0-only
"""Forge 1.20.1 member mapping. All inputs come from the local installation."""
import re
import subprocess
from pathlib import Path

STAMP = "1.20.1-20230612.114412"
TOOL = "net/minecraftforge/ForgeAutoRenamingTool/0.1.25/ForgeAutoRenamingTool-0.1.25-all.jar"
TYPES = dict(zip("byte char double float int long short boolean void".split(), "BCDFIJSZV"))
METHOD = re.compile(r"(?:\d+:\d+:)?(\S+) ([\w$]+)\((.*?)\)(?::\d+:\d+)?")
FIELD = re.compile(r"\S+ ([\w$]+)")


def descriptor(name, aliases):
    base = name.split("[", 1)[0]
    array = "[" * name.count("[")
    internal = base.replace(".", "/")
    return array + TYPES.get(base, "L" + aliases.get(internal, internal) + ";")


def signature(match, aliases):
    result, _, params = match.groups()
    inputs = "".join(descriptor(t, aliases) for t in params.split(",") if t)
    return "(" + inputs + ")" + descriptor(result, aliases)


def generate(libs: Path, output: Path):
    """Join the two installer tables by owner, obfuscated name and overload."""
    merged = libs / f"de/oceanlabs/mcp/mcp_config/{STAMP}/mcp_config-{STAMP}-mappings-merged.txt"
    client = libs / f"net/minecraft/client/{STAMP}/client-{STAMP}-mappings.txt"
    names = {}
    with merged.open(encoding="utf8") as table:
        if not next(table).startswith("tsrg2 "):
            raise ValueError("需要 Forge 1.20.1 安装生成的 TSRG2 映射")
        for line in table:
            if not line.strip() or line.startswith("\t\t"):
                continue
            fields = line.split()
            if not line.startswith("\t"):
                owner = fields[0]
            elif len(fields) in (2, 3):
                names[owner, fields[0], fields[1] if len(fields) == 3 else ""] = fields[-1]

    lines = client.read_text(encoding="utf8").splitlines()
    classes = {}
    for row in lines:
        if row.endswith(":") and " -> " in row and not row.startswith("#"):
            java, obf = row[:-1].replace(".", "/").split(" -> ")
            classes[java] = obf
    # Forge already uses readable class names. Rename only methods and fields.
    with output.open("w", encoding="utf8", newline="\n") as mapping:
        for row in lines:
            if row.startswith("#") or " -> " not in row:
                continue
            member, symbol = row.strip().split(" -> ", 1)
            if row.endswith(":"):
                java = member.replace(".", "/")
                owner = classes[java]
                mapping.write(f"{java} {java}\n")
                continue
            method = METHOD.fullmatch(member)
            if method:
                identifier = method.group(2)
                desc = signature(method, classes)
                source = identifier + " " + signature(method, {})
            else:
                field = FIELD.fullmatch(member)
                if not field:
                    continue
                identifier = source = field.group(1)
                desc = ""
            target = names.get((owner, symbol, desc))
            if target and identifier != target:
                mapping.write(f"\t{source} {target}\n")


def rename(java, libs, folder, source, target, classpath, reverse=False):
    table = folder / "members.tsrg"
    if not table.exists():
        generate(libs, table)
    cmd = [java, "-Duser.language=en", "-jar", libs / TOOL,
           "--input", source, "--output", target, "--map", table]
    if reverse:
        cmd.append("--reverse")
    for lib in classpath:
        if lib != source:
            cmd.extend(["--lib", lib])
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL)
