# S7: Stream Deck profile file format

Date: 2026-11-06
Task: phantomdeck-core 1.4. Requirements: 2.1, 2.3.

## Verdict: commit

Task 5.1 should **commit** a profile exported by hand from the Stream Deck app (`PhantomDeck.streamDeckProfile`), not generate one at build time.

A generator is technically possible. The container is a plain zip with JSON inside, and one reference project already rewrites a profile with a script. The reason for "commit" is risk: Elgato documents only the export path, and nothing on disk or online proves the app accepts a hand-built file. That part is an open question (see below), so the safer choice applies.

## Evidence

### How the manifest refers to the profile

Elgato's profile guide (docs.elgato.com/streamdeck/sdk/guides/profiles) describes the workflow: drag the plugin's actions onto the canvas in the app, export the profile from the Profiles tab, put the `.streamDeckProfile` file inside the `*.sdPlugin` directory, and register it in the manifest `Profiles` array.

Entry fields seen in the docs and in both reference manifests: `Name`, `DeviceType`, `Readonly`, `DontAutoSwitchWhenInstalled`, and (documented, optional) `AutoInstall`.

- `Name` is the path of the `.streamDeckProfile` file relative to the manifest, without the extension. Both references use a bare name, so `"Name": "PhantomDeck"` maps to `PhantomDeck.streamDeckProfile` next to `manifest.json`.
- `DeviceType` 0 is the classic 15-key deck.
- The plugin switches to it with `streamDeck.profiles.switchToProfile(deviceId, "PhantomDeck")`, using the same `Name`.
- Plugins cannot switch to user-made profiles, only to profiles bundled with the plugin.
- By default the app prompts the user to install the bundled profile when the plugin is installed.

### What an exported file contains

Both reference plugins ship a `.streamDeckProfile` that is a zip archive (deflate):

```
package.json                         app/OS metadata, FormatVersion 1, RequiredPlugins
Profiles/<UUID>.sdProfile/
  manifest.json                      profile: Device, Name, Pages, Version "3.0"
  Profiles/<page-UUID>/
    manifest.json                    page: Controllers[], Icon, Name
    Images/                          button images (empty in both references)
```

- `package.json` records `AppVersion`, `DeviceModel` (the MK.2 model code), `FormatVersion`, `OSType`, `OSVersion` and `RequiredPlugins` (the plugin UUID plus the built-in `com.elgato.streamdeck.page`).
- The profile `manifest.json` has `Device.Model`, a `Device.UUID`, `Name`, `Pages.{Current,Default,Pages[]}`, `Version` and an `AppIdentifier`.
- Each page manifest has one `Controllers` entry of type `Keypad` whose `Actions` object is keyed by `"column,row"` (`"0,0"` to `"4,2"`, 15 keys). Each action holds `ActionID` (a UUID), `LinkedTitle`, `Name`, `Plugin {Name, UUID, Version}`, `Resources`, `Settings`, `State`, `States` and `UUID` (the action UUID).

For PhantomDeck this means one page, 15 entries, every entry with `UUID` `com.phantomdeck.deck.slot`, and profile `Name` `PhantomDeck`. That is easy to produce as JSON.

### What the reference projects do

- kirocan-streamdeck and musedeck both **commit** a hand-exported `.streamDeckProfile` and list it in the manifest with `DeviceType` 0.
- The exports are not clean. Each contains extra pages: kirocan has three page folders, one of them with an empty `Keypad`, and musedeck has two. The `Pages` list in the profile manifest names fewer pages than exist as folders, and musedeck's `Current` page is an all-zero UUID.
- musedeck also has `scripts/generate-clean-profile.py`. It loads an exported page, rewrites each action's name and UUID in place, writes a new top-level manifest with a single page, and re-zips. So the project itself had to start from an export. It does not build a profile from nothing.
- Both references are Apache-2.0 (checked their LICENSE files). Nothing was copied. The structure above was only read.

### What is machine-specific in an export

The exports carry values that come from the exporting machine and app: `AppVersion`, `OSVersion`, a device UUID, `ActionID` values, and the plugin `Version`. How strictly the app validates these on import is not documented. A generated file would have to invent them.

## Why not generate

1. The format has no official specification. Only the export path is documented.
2. The app's import validation is unknown. A wrong field could make the import fail silently or the profile show empty keys, and the failure would only be visible on hardware.
3. Both reference projects needed an export as the starting point.
4. A committed export is a real, known-good artifact. Task 5.2 can read it back and compare position count, action UUID, device type and name, which covers requirements 2.2 and 2.4.

## Open questions

1. Does the Stream Deck app accept a `.streamDeckProfile` built by a script from scratch (invented UUIDs, no export)? Nothing on disk or in the docs answers this. Testing needs the owner to import a generated file by hand.
2. Which fields the app checks on import (`AppVersion`, `Device.UUID`, `ActionID`). Unknown.
3. Does an export contain only one page when the profile has one page? The references show leftover page folders, so the owner should check the exported archive.

## Instructions for the owner (needed before task 5.1)

1. In the Stream Deck app, with the MK.2 connected, create a profile named `PhantomDeck`.
2. Drag the action `com.phantomdeck.deck.slot` onto all 15 keys. The plugin must be installed first so the action appears in the list.
3. Keep exactly one page. Right-click the profile in the Profiles tab and choose Export.
4. Save it as `PhantomDeck.streamDeckProfile` and give it to the task 5.1 worker.
5. Before committing, unzip it and check that no personal data is inside (device serial, user paths). Strip any that appear.

## Impact on task 5.1

- Commit `PhantomDeck.streamDeckProfile` beside the manifest and add `{ "Name": "PhantomDeck", "DeviceType": 0, "Readonly": false, "DontAutoSwitchWhenInstalled": false }` to `Profiles`.
- Task 5.2 compares the committed file against the Layout.
- If the owner later shows that a script-built profile imports correctly, switching to "generate" is a small follow-up.
