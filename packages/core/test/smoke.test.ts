import { describe, expect, it } from "vitest";
import fc from "fast-check";
import * as core from "../src/index";
import { CORE_VERSION } from "../src/index";
import type {
  ContributionHostOptions,
  ContributionHostStore,
  DrawerContribution,
  DrawerNav,
  HoldReleaseInfo,
  HoldTimer,
  KeyAnimation,
  KeyAnimator,
  KeyAnimatorOptions,
  KeyEffect,
  KeyFeedback,
  KeySurface,
  OpenerSurface,
  PressEffect,
  SubPageId,
} from "../src/index";
describe("workspace smoke test", () => {
  it("loads the core package", () => {
    expect(CORE_VERSION).toBe("0.0.0");
  });
  it("runs fast-check", () => {
    fc.assert(fc.property(fc.integer(), (n) => n + 0 === n));
  });
});
describe("public exports for drawer contributors (phantomdeck-cli X1, X2, X7)", () => {
  it("exports the contribution runtime names", () => {
    for (const name of ["ContributionHost", "createKeyAnimator", "custom", "DrawerRegistry", "DrawerContributionError"]) {
      expect(typeof (core as Record<string, unknown>)[name], name).toBe("function");
    }
  });
  it("exports the contribution types", () => {
    // Compile-time check: each type resolves from the public entry point.
    type Exported = [
      ContributionHostOptions,
      ContributionHostStore,
      DrawerContribution,
      DrawerNav,
      HoldReleaseInfo,
      HoldTimer,
      KeyAnimation,
      KeyAnimator,
      KeyAnimatorOptions,
      KeyEffect,
      KeyFeedback,
      KeySurface,
      OpenerSurface,
      PressEffect,
      SubPageId,
    ];
    const effect: KeyEffect = { type: "KEY", drawer: "kiro-cli", sub: null, keyId: "k" };
    const asPress: PressEffect = effect;
    expect(asPress).toBe(effect);
    expect([] as unknown as Exported).toEqual([]);
  });

  it("exports the working-screen alert entry point (X5)", () => {
    expect(typeof core.ContributionHost.prototype.setAlert).toBe("function");
    expect(typeof core.DeckStore.prototype.setAlert).toBe("function");
  });
  it("exports the hold gesture limit (X10)", () => {
    expect(core.MAX_HOLD_MS).toBe(10_000);
  });
});
