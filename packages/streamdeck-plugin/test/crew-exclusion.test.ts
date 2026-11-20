import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createOriginGate, createSessionOriginClassifier, createTurnWatcher } from "@phantomdeck/core";
import { createCrewSessionLookup, isCrewSession } from "../src/crew-exclusion";
import { createNodeHealthFs } from "../src/health-wiring";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tree(sessions: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), "pd-crew-excl-"));
  dirs.push(root);
  for (const [id, json] of Object.entries(sessions)) {
    mkdirSync(join(root, "ws1", id), { recursive: true });
    writeFileSync(join(root, "ws1", id, "session.json"), JSON.stringify(json));
  }
  return root;
}

const crew = { agentMode: "kirocrew", _meta: { kiro: { customAgents: [{ id: "kirocrew" }] } } };
const crewVibe = { agentMode: "vibe", _meta: { kiro: { customAgents: [{ id: "kirocrew" }] } } };
const lite = { agentMode: "kirocrew-lite" };
const ide = { agentMode: "vibe", _meta: { kiro: { policyPreset: ["edit-workspace"] } } };
const subAgent = { agentMode: "wf-coder", _meta: { kiro: {} } };

describe("isCrewSession", () => {
  it("matches Crew agent modes and Crew custom agents", () => {
    for (const j of [crew, crewVibe, lite]) expect(isCrewSession(j)).toBe(true);
  });
  it("does not match IDE, spec, sub-agent or malformed sessions", () => {
    for (const j of [ide, subAgent, { agentMode: "spec" }, {}, null, "x", []]) expect(isCrewSession(j)).toBe(false);
  });
});

describe("crew exclusion end to end", () => {
  const ids = { crew: "sess_crew0001", ide: "sess_ide00001", sub: "sess_sub00001" };
  const root = () => tree({ [ids.crew]: crew, [ids.ide]: ide, [ids.sub]: subAgent });

  it("a Crew hook submit does not open working; IDE and IDE sub-agent submits do", async () => {
    const lookup = createCrewSessionLookup(root());
    const classifier = createSessionOriginClassifier({ fs: { read: async () => null }, now: () => 0, isExcluded: lookup });
    const calls: string[] = [];
    const gate = createOriginGate({
      classifier,
      logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
      onSubmit: (id) => void calls.push(`submit:${id}`),
      onStop: (id) => void calls.push(`stop:${id}`),
    });
    gate.onSubmit(ids.crew);
    gate.onStop(ids.crew);
    gate.onSubmit(ids.ide);
    gate.onSubmit(ids.sub);
    await new Promise<void>((r) => setTimeout(r, 30));
    expect(calls).toEqual([`submit:${ids.ide}`, `submit:${ids.sub}`]);
  });

  it("a Crew turn_start is skipped by the turn watcher; IDE and sub-agent turns are reported", () => {
    const r = root();
    const line = JSON.stringify({ payload: { type: "turn_start", turnId: "t1" } }) + "\n";
    for (const id of Object.values(ids)) writeFileSync(join(r, "ws1", id, "messages.jsonl"), line);
    const started: string[] = [];
    createTurnWatcher({
      fs: createNodeHealthFs(),
      root: r,
      now: () => Date.now(),
      onStart: (id) => void started.push(id),
      onEnd: () => {},
      isExcludedSession: isCrewSession,
    }).poll();
    expect(started.sort()).toEqual([ids.ide, ids.sub].sort());
  });

  it("an unknown session id is not excluded", async () => {
    expect(await createCrewSessionLookup(root())("sess_nothere1")).toBe(false);
  });
});
