# Kiro Crew drawer acceptance (task 4)

Spec: `crew-sessions-drawer`, task 4. Requirements 1.3, 1.4, 3.4, 3.5, 4.2.

- Date: 2026-11-19 (owner check; file written 2026-11-19 from `date`).
- Versions: `kirocrew --version` prints `kirocrew 0.12.2`. `KiroCrew.app` `CFBundleShortVersionString` is `0.12.2`. Gateway at `localhost:5476`.
- Tester: owner, on the deck. Screenshots stayed in `/tmp` and are not committed.

## Results

| Check | Result | Notes |
| --- | --- | --- |
| Approval blink on (2,0) | PASS | Test session "PhantomDeck approval test file" (created by the agent at the owner's request; one prompt asking to create a file in `/tmp`) reached `pending_approval` about 12 s after the prompt. The Crew key blinked and the card showed `APPROVE?` first in the drawer. The owner answered the approval in the Crew app. The owner report does not say on which screen the blink was seen. |
| Hold_Stop on a working or waiting card | PASS | Owner: "hold to stop works". |
| Press opens the right session (Open Question 2) | PASS | "test2" opened the session shown at the top of the app. Earlier presses on other cards opened existing sessions that the app considered sleeping; they then appeared in the app sidebar. `kirocrew open` created no new session: every slot's created date is before 2026-11-19. Two sessions are titled "testing". |
| Offline with the Gateway stopped | PASS | With the Kiro Crew app quit, the key went offline and presses did nothing. It recovered after the app was reopened. |

Open Question 2 is answered: `kirocrew open <slot_key>` opens that slot.

## Fixes made during the check

- 6558696: order cards like the app sidebar, using the timestamp fields.
- 4a1111e: approval and running sessions first.
- 3a0546a: then only the 6 newest sessions.
- 2e4abd7: date badge and day colours on cards.
- 72118bc: card name centred.
- cc577fa: offline key has no "offline" text and a 0.7 dim layer.
- f928880: Crew key always live on the working screen.

An earlier "working animation after a card press" was traced to a real IDE turn at the same time, not to the press.

## Seen on the deck after the fixes

- 2e4abd7 (date badge, day colours): seen, reported good.
- 72118bc (centred name), cc577fa (dim offline key), f928880 (Crew key live on the working screen): not yet seen on the deck.

## Open questions

1. The app's awake or sleeping state depends on client-only storage (unread, open), so the deck list can differ from the app sidebar.
2. The Crew key staying live on the working screen (f928880), and so the blink on the working screen, is not yet seen on the deck.
3. The centred name (72118bc) and the dim offline key (cc577fa) are not yet seen on the deck.
