# PhantomDeck demo video

## Goal

Create a public YouTube demo of about 2:56 (the rules allow three minutes at most) for the Kiroween 2026 Costume Contest. Show the physical Stream Deck MK.2 first, then show how PhantomDeck helps a developer use Kiro IDE, Kiro CLI and Kiro Crew.

The first 30 seconds matter most. They carry the costume story, the product name, the problem and the approval jump.

Narration uses ElevenLabs. Tone: warm, cinematic, lightly mischievous, not a horror trailer. Speak to "you" throughout. Do not use copyrighted music.

## Timeline at a glance

| Time | Length | Section |
| --- | --- | --- |
| 0:00-0:18 | 18 s | The costume and the product |
| 0:18-0:43 | 25 s | Info card, approval alerts and the session jump |
| 0:43-1:08 | 25 s | Capture and input |
| 1:08-1:35 | 27 s | Drawers: Kiro Ops, Snippets, Git, Specs |
| 1:35-1:54 | 19 s | Kiro CLI |
| 1:54-2:11 | 17 s | Kiro Crew |
| 2:11-2:26 | 15 s | The scene follows context |
| 2:26-2:48 | 22 s | Built with Kiro |
| 2:48-2:56 | 8 s | Closing |

Total: 176 seconds. Keep the edit under 3:00 with a few seconds to spare.

## 0:00-0:18 — The costume and the product

Show a close-up of the real deck in the first frame. The ghost runs and the pumpkin follows. Cut to the home page and the three Kiro targets for the last line.

> This Kiroween, Kiro came alive.
>
> But something was already waiting for it.
>
> A haunted pumpkin hunts Kiro's ghost across fifteen haunted keys as Kiro's context fills.
>
> Meet PhantomDeck: the physical control panel that brings Kiro IDE, Kiro CLI, and Kiro Crew to your desk.

## 0:18-0:43 — Info card, approval alerts and the session jump

Info card, full screen, 3 seconds, while the first sentence starts:

- Icon: the PhantomDeck ghost on the dark purple background.
- Title: `PhantomDeck`
- Subtitle: `Know when Kiro needs you`

Then cut to the live desktop and the real deck:

1. Kiro IDE has a pending approval in a tab that is not on screen. The Sessions key breathes. Press it and show Kiro jump to the waiting tab.
2. Close-up of the physical deck for one or two seconds with the Kiro CLI, Sessions and Kiro Crew keys all breathing.
3. Show the approval card in Kiro. Answer it yourself.

Narration, with ElevenLabs tone tags:

> [thoughtful] Kiro can work for minutes, and the session that needs you is rarely the one on screen.
> [calm] When a session needs your attention, the Sessions key breathes.
> [excited] One press takes you to it. The Kiro CLI and Kiro Crew keys breathe too.
> [confident] You decide, in Kiro.

Preparation:

- Use a harmless prompt limited to `/tmp`, for example creating `/tmp/phantomdeck-demo.txt`.
- The Kiro CLI key only breathes when kiro-cli really asks. In the "approve for me" mode no approval record is written, so switch the CLI to a mode that asks.
- Kiro Crew: start one harmless approval and leave it pending until the shot is done.
- If Kiro IDE auto-approves the prompt, use one that needs a tool the IDE has not approved yet.

## 0:43-1:08 — Capture and input

Lower-third: `Capture into the chat` / `Screenshot · Rec · Voice · Ask Kiro`

> Capture and input keys put what you see straight into the Kiro chat.
>
> Screenshot: press, drag over an area, and it is attached to the chat.
>
> Rec and Phone Rec turn your screen or your iPhone camera into frames for Kiro.
>
> Voice starts dictation for your prompt.
>
> Ask Kiro gathers selections and pastes them together.
>
> Nothing is sent until you press Enter.

| Line | Show |
| --- | --- |
| Intro | Home page, close-up of the capture keys |
| Screenshot | Press, the crosshair, drag, the file appears in the chat |
| Rec and Phone Rec | Screen Rec press, then the frames in the chat. The iPhone clip, then its frames |
| Voice | Press, say one short sentence, text lands in the chat input |
| Ask Kiro | Select text, press, select more, press, press with nothing selected, the basket is pasted |
| Closing line | The chat input with text in it and nothing sent |

Notes:

- Do not show the Phone Rec QR code. Its Upload URL contains a secret token.
- Click into the chat input before Voice, Screenshot and Phone Rec. These keys do not move the cursor.
- Record each action separately and join them with jump cuts. Screen Rec and the iPhone clip take several seconds.

## 1:08-1:35 — Drawers

Lower-third: `Prompts in one press` / `Kiro Ops · Snippets · Git · Specs`

> The drawers write the prompt for you.
>
> Kiro Ops works on the file you have open: Explain, Fix Bug, Write Tests, one press each.
>
> Snippets add a prompt qualifier like Be Honest or Keep Short. Struct has Kiro rewrite your prompt.
>
> Git sends commit, review, PR description and conflict prompts in one press.
>
> Specs start a spec, run the next task, or check what is done.

| Line | Show |
| --- | --- |
| Bridge | Home page, the drawer keys |
| Kiro Ops | Open the drawer, press Explain, show the file reference and prompt in the chat |
| Snippets | Press Be Honest, the text lands in the chat input. Then Struct at row 2, column 4 |
| Git | Open the drawer, press Commit |
| Specs | Open the drawer, press Next Task |

Ops, Struct, Git and Specs keys send the prompt and press Return. Record this section in a scratch workspace and chat, not in a real project. Snippets only insert text.

## 1:35-1:54 — Kiro CLI

Lower-third: `Your Kiro CLI sessions` / `Focus · Resume · Hold to stop`

Show a live `kiro-cli` session in iTerm2 or Terminal.app. Open the drawer, press a card to bring its tab forward, then hold a working card to stop it.

> The Kiro CLI drawer shows the sessions you run in your own terminal. Press a card to focus it, or hold a working card to stop its turn.

## 1:54-2:11 — Kiro Crew

Lower-third: `Your Kiro Crew sessions` / `Open · New · Hold to stop`

Open the Crew drawer. Show the cards with their dates and colours, press one to open it in the Kiro Crew app, press New Session, and hold a working card.

> The Kiro Crew drawer brings your Crew sessions to the same deck. Open a session, start a new one, or hold a working card to stop it.

## 2:11-2:26 — The scene follows context

Lower-third: `The scene follows context` / `Normal · Worried · On fire`

Show the normal, worried and on-fire scenes on the physical deck. Keep the Kiro CLI, Sessions, Kiro Crew and Stop keys visible.

> While Kiro works, the whole deck becomes a scene. The mood follows the session, from normal to worried to on fire as the context fills.

## 2:26-2:48 — Built with Kiro

Lower-third: `Built with Kiro` / `Specs · Steering · Hooks · PBT · MCP`

Show Kiro IDE with the three spec folders (requirements, design, tasks), the steering files, the hook file, a property test and the deck-capture MCP. Do not leave private paths or tokens visible.

> PhantomDeck was built in Kiro IDE with three approved specs, steering documents, agent hooks and property-based tests. A development-only MCP captured the deck. Context7 supplied current library APIs, and Markdownlint checked the docs.

## 2:48-2:56 — Closing

Return to the real deck, the home page or the working scene.

> Kiro IDE, Kiro CLI and Kiro Crew, on fifteen haunted keys. This is PhantomDeck.

## Safety and editing notes

- Keep the final video under three minutes. Aim for 2:56.
- Do not show tokens, cookies, the Phone Rec QR code, private paths, personal notifications or private chat text.
- The deck never approves or rejects. Answer approvals yourself, and only when the action is harmless.
- Record the physical deck with a phone. Use the Stream Deck app captures only as supporting footage, because they do not show animation or the breathing keys.
- Leave short pauses between sentences so the picture can catch up. Most ElevenLabs models accept `<break time="0.5s" />`. If yours does not, generate each line separately and place the gaps in the edit.
- Add chapter names on YouTube that match the lower-thirds.
- Upload the finished video as public, not unlisted, and add the link to the Devpost submission.
