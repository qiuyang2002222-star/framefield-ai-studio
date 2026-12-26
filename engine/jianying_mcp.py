"""Framefield's local Jianying MCP adapter (stdio), not an official Jianying service."""

from mcp.server.fastmcp import FastMCP
from editor import draft, render

mcp = FastMCP("Framefield Jianying")


@mcp.tool()
def create_jianying_draft(rows: list[dict], ratio: str) -> dict:
    """Create a new editable Jianying draft with a video track and timed text track."""
    return draft(rows, ratio)


@mcp.tool()
def render_preview(rows: list[dict], ratio: str) -> dict:
    """Render the same approved timeline as a playable MP4 using local FFmpeg."""
    return render(rows, ratio)


if __name__ == "__main__":
    mcp.run(transport="stdio")
