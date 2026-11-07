import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { captureDeck } from "./capture.ts";
import { macOs } from "./os-mac.ts";
import { SHOT_DIR } from "./paths.ts";

const server = new McpServer({ name: "deck-capture", version: "0.0.0" });

// No input schema on purpose: the caller cannot choose a window, app or path.
server.registerTool(
  "capture_deck",
  {
    description:
      'Bring the "Elgato Stream Deck" app to the front and capture only its main window. ' +
      "Returns the PNG image. Development tool: a screenshot is one frame of the app " +
      "window, not the physical deck.",
  },
  async () => {
    const result = await captureDeck(macOs, SHOT_DIR);
    if (!result.ok) {
      return { isError: true, content: [{ type: "text" as const, text: result.error }] };
    }
    const content: Array<
      { type: "text"; text: string } | { type: "image"; data: string; mimeType: string }
    > = [
      { type: "text", text: `Saved to ${result.path}` },
      { type: "image", data: result.png.toString("base64"), mimeType: "image/png" },
    ];
    if (result.note !== undefined) content.push({ type: "text", text: result.note });
    return { content };
  },
);

await server.connect(new StdioServerTransport());
