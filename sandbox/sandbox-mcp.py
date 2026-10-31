#!/opt/sandbox-mcp/bin/python3
"""MCP server for the sandbox LXC (CT 215): a shell the model owns.

Tools: run (bash), read_file, write_file. Streamable HTTP on :8000/mcp, bearer token from
/etc/sandbox-mcp/token. Runs as root inside an unprivileged container; the container's
firewall drops all traffic out except to the egress proxy (CT 216), which only lets
package installs through. See docs/services.md. Needs the 1.x SDK: pip install "mcp<2"
(2.x renamed FastMCP).
"""
import os, subprocess

from mcp.server.auth.provider import AccessToken, TokenVerifier
from mcp.server.auth.settings import AuthSettings
from mcp.server.fastmcp import FastMCP

TOKEN = open("/etc/sandbox-mcp/token").read().strip()
MAX_OUT = 20_000  # characters of output returned per call

INSTRUCTIONS = """\
This is your own Debian 13 machine (a container on Jason's home server). You are root.
Do what you like in it: run and test scripts, install tools (apt install ripgrep, pip install ...),
check the date/time or the hardware, keep files. /notes survives everything (snapshots and
rollbacks); keep notes there that you want to find again in later chats.
Network: only package installs work (Debian mirrors, PyPI, npm, crates.io through a proxy that
is already configured). Everything else, including other machines on this network, is blocked
on purpose; don't try to get around it. If the box gets broken it can be rolled back.
"""


class Bearer(TokenVerifier):
    async def verify_token(self, token: str) -> AccessToken | None:
        if token == TOKEN:
            return AccessToken(token=token, client_id="sandbox", scopes=[])
        return None


mcp = FastMCP(
    "sandbox",
    instructions=INSTRUCTIONS,
    host="0.0.0.0",
    port=8000,
    token_verifier=Bearer(),
    auth=AuthSettings(issuer_url="http://192.168.1.65:8000", resource_server_url="http://192.168.1.65:8000"),
)


def clip(s: str) -> str:
    return s if len(s) <= MAX_OUT else s[:MAX_OUT // 2] + f"\n... [{len(s) - MAX_OUT} chars cut] ...\n" + s[-MAX_OUT // 2:]


@mcp.tool()
def run(command: str, timeout: int = 120, cwd: str = "/root") -> str:
    """Run a bash command as root in the sandbox and return exit code, stdout and stderr.

    timeout is in seconds (max 900). State between calls lives on disk, not in the shell.
    """
    try:
        p = subprocess.run(["bash", "-lc", command], cwd=cwd, capture_output=True, text=True,
                           timeout=min(max(timeout, 1), 900), env=os.environ | {"TERM": "dumb"})
        out = f"exit {p.returncode}\n"
        if p.stdout:
            out += f"--- stdout\n{p.stdout}"
        if p.stderr:
            out += f"--- stderr\n{p.stderr}"
        return clip(out)
    except subprocess.TimeoutExpired as e:
        return clip(f"timed out after {e.timeout} s\n{e.stdout or ''}{e.stderr or ''}")


@mcp.tool()
def read_file(path: str) -> str:
    """Read a text file from the sandbox."""
    with open(path, errors="replace") as f:
        return clip(f.read())


@mcp.tool()
def write_file(path: str, content: str) -> str:
    """Write (replace) a text file in the sandbox, creating parent directories."""
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "w") as f:
        f.write(content)
    return f"wrote {len(content)} chars to {path}"


if __name__ == "__main__":
    mcp.run(transport="streamable-http")
