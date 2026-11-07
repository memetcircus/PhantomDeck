# PhantomDeck

A Halloween-themed Elgato Stream Deck plugin for macOS that turns the Stream Deck into a haunted physical control panel for Kiro IDE and Kiro CLI.

Built for Kiroween 2026, category Costume Contest.

> Work in progress. Specs, steering and hooks live in [`.kiro/`](.kiro/).

## Development tools

`tools/deck-capture-mcp/` is an optional MCP server that lets Kiro see the Stream Deck app while it builds PhantomDeck. It is development-only, is not part of the plugin bundle and is not a product feature.

It has one tool, `capture_deck`. The tool brings the "Elgato Stream Deck" app to the front and captures only that app's main window, never the full screen. Captures are saved under `/tmp/phantomdeck-shots/` with a name the server chooses.

A capture shows one frame of the app window. It does not show the physical deck.

Requirements: macOS, Node.js 22.18 or newer, and Screen & System Audio Recording permission for Kiro (System Settings > Privacy & Security).

```sh
cd tools/deck-capture-mcp
npm install
npm start
```

Kiro starts the server by itself from `.kiro/settings/mcp.json`, so `npm start` is only needed to run it by hand.

## Prior work

PhantomDeck is a new project, built during the Kiroween 2026 Submission Period for the Elgato Stream Deck. Its author's earlier Kiro plugins served as references; code adapted from them was restructured and rewritten here.

## License

Apache License 2.0, see [LICENSE](LICENSE).
