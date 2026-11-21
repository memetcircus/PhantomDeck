# Marketplace submission notes

Working notes for the Elgato Marketplace listing of PhantomDeck. The rules come from the Elgato [plugin guidelines](https://docs.elgato.com/guidelines/stream-deck/plugins/) and [product guidelines](https://docs.elgato.com/guidelines/products). The repository is private for now.

## Product name

PhantomDeck

## Short description

A Halloween control panel for Kiro IDE, Kiro CLI and Kiro Crew on the 15-key Stream Deck, with a ghost that runs across the keys while Kiro works.

(About 150 characters.)

## Long description

PhantomDeck turns a classic 15-key Stream Deck MK.2 into a physical control panel for Kiro IDE, Kiro CLI and Kiro Crew, in a Halloween look. When Kiro starts working, the whole deck becomes a working screen where a ghost runs across the keys. The ghost changes mood (normal, worried, on fire) as the session fills its context window or collects images. When Kiro finishes, the deck returns to the home page.

What you get:

- Kiro IDE: prompt, snippet, Kiro Ops, Git and Specs keys, a Sessions drawer (new session, previous and next tab, close session, find in chat), and a Stats drawer (context, media, credits, model).
- Kiro CLI: a drawer with live cards for the `kiro-cli` sessions running in your own iTerm2 or Terminal.app tabs. Focus a tab, resume a past session, start a new one, switch the model, compact, open a tangent, use voice input. Hold a working card for about one second to stop the turn.
- Kiro Crew: a drawer with your active Crew sessions. A card blinks when a turn waits for approval, and a New Session key opens an empty session.
- Approval alerts: the Sessions key and the CLI and Crew keys pulse when Kiro waits for a tool approval. Pressing the Sessions key jumps to the waiting session's tab. PhantomDeck never approves or rejects anything for you.
- Capture and input keys: screenshot, screen recording and phone video are pasted into the chat as file references, and Ask Kiro collects selections into one prompt. Your clipboard is saved first and restored afterwards.
- One-click install: the plugin installs its own profile and the Kiro hook file it needs. No terminal setup.

Requirements: macOS 13 or later, Stream Deck app 7.1 or later, and a classic 15-key Stream Deck MK.2. Other Stream Deck models and Windows are not supported. Kiro IDE and Kiro CLI are separate products that you install yourself.

## Keywords

Kiro, Kiro IDE, Kiro CLI, Kiro Crew, AI coding, coding agent, developer tools, Halloween, ghost, prompts, snippets, screenshot

## Category

AI Coding (manifest `Category`). The plugin name and category differ on purpose, because the Elgato guidelines say not to use the same or similar values. `streamdeck validate` warns "Category should match plugin name"; that warning contradicts the guideline page and is ignored.

## Release notes for 0.1.0

First public release.

- Home page with Snippets, Kiro Ops, Git, Specs, Rec, Sessions, Stats, Kiro CLI and Kiro Crew drawers.
- Working screen with normal, worried and on-fire ghost scenes.
- Approval alerts for IDE, CLI and Crew sessions.
- Screenshot, screen recording, phone video and Ask Kiro keys with clipboard restore.
- Installs its profile and Kiro hooks on first start.

## Supported devices and OS

- Device: classic Stream Deck MK.2, 15 keys, 5x3 (DeviceType 0).
- OS: macOS 13 or later.
- Stream Deck app: 7.1 or later.

## Additional Links (add after the repository is public)

- Repository: <https://github.com/memetcircus/PhantomDeck>
- README: <https://github.com/memetcircus/PhantomDeck#readme>

Do not put donation links or copyright text in the plugin's property inspector. Use these links instead.

## AI usage declaration

The code, specifications and documentation of PhantomDeck were produced with Kiro, an AI coding assistant, and reviewed by the author. The product description and these listing texts were drafted with AI assistance and reviewed by the author.

[Owner to confirm how the key art, icons and scene frames were created and state it here]

The action list and category icons are simple hand-written SVG outlines. The marketplace gallery images are composed from real captures of the Stream Deck app and a video of the real device.

## Marketplace files

Local, not committed: `repo_images_and_video/marketplace/`

- `thumbnail.png`, `gallery-1.png`, `gallery-2.png`, `gallery-3.png`: 1920x960 PNG.
- `demo-1080p.mp4`: 1920x1080 H.264, no audio.

Package: `npm run pack:marketplace -w @phantomdeck/streamdeck-plugin` writes `dist/com.phantomdeck.deck.marketplace.streamDeckPlugin`. It is the plugin without the manifest `URL` field (the repository is private). The repository manifest is not changed.

## Pre-submission checklist

- [ ] Create the Maker Console organisation and accept the Maker Agreement (owner).
- [ ] Set the manifest `Author` to the Marketplace organisation name. It is `memetcircus` today. Elgato asks for the organisation name there.
- [ ] Make the repository public, then add the Additional Links above.
- [ ] Test the marketplace package from a clean install (owner), without touching the GitHub release.
- [ ] Look at every gallery image and the video, and replace any frame you do not like.
- [ ] Fill in the art provenance line in the AI usage declaration.
- [ ] Submit. Review takes 4 to 10 working days. Do not rely on the listing for the contest.

## Known risks

- Category saturation: Elgato asks Makers to consider saturated categories. AI and developer-tool plugins may be common.
- AI usage rule: Elgato rejects products made entirely with AI and requires a declaration. The declaration above must be accurate, including the art.
- Programmatic frame rate: the working screen sends about 15 frames per second to every key, while Elgato recommends at most 10 programmatic calls per second. This can be a review finding. The animation is unchanged on purpose.
- Trademark: the name and description mention Kiro, a product of another company. The text only states that PhantomDeck works with it.
