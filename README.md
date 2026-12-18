# @bitlade/mcp

MCP server (stdio, no dependencies) for [Bitlade Pay](https://bitlade.com), the non-custodial crypto payment gateway. It lets Claude, Cursor, Codex and other MCP clients create and check invoices and fetch integration code for your stack.

## Tools
`create_invoice`, `get_invoice`, `list_invoices`, `cancel_invoice`, `simulate_payment` (test keys only), `list_assets`, `list_currencies`, `list_refunds`, `get_refund`, `list_late_payments`, `get_integration_guide`. Guides are also resources at `bitlade://guide/<framework>`.

## Setup
Claude Code:
```bash
claude mcp add bitlade --env BITLADE_API_KEY=tp_test_xxx -- npx -y @bitlade/mcp
```
Claude Desktop, Cursor (`.cursor/mcp.json`) and other clients:
```json
{ "mcpServers": { "bitlade": { "command": "npx", "args": ["-y", "@bitlade/mcp"], "env": { "BITLADE_API_KEY": "tp_test_xxx" } } } }
```
Environment: `BITLADE_API_KEY` (needed for invoice tools; `get_integration_guide` works without it), `BITLADE_API_BASE` (default `https://api.bitlade.com`). Use a test key while you experiment.

Docs: https://docs.bitlade.com · Licence: MIT
