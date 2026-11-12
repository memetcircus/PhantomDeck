/*
 * Attribution: adapted from kirocan-streamdeck (Apache-2.0, Copyright 2026 Mehmet Akif Acar).
 * Source: packages/streamdeck-plugin/src/profile-manager.ts. Modified for PhantomDeck. See NOTICE.
 */
import type { Logger } from "@phantomdeck/core";

/** Name of the profile distributed with the plugin (must match the manifest). */
export const PROFILE_NAME = "PhantomDeck";

/** DeviceType 0: the classic 15-key Stream Deck (R28.2). */
export const CLASSIC_DEVICE_TYPE = 0;

/** The device fields the manager reads. */
export interface ProfileDevice {
  id: string;
  type: number;
  isConnected: boolean;
}

export interface ProfileManagerOptions {
  /** Returns the devices the SDK currently knows. */
  getDevices: () => Iterable<ProfileDevice>;
  switchToProfile: (deviceId: string, profile: string) => Promise<void>;
  logger: Logger;
}

/**
 * Switches connected classic devices to the PhantomDeck profile when the monitored
 * application launches (R28.2). The SDK reports launch only, not focus (R28.4).
 */
export class ProfileManager {
  constructor(private readonly opts: ProfileManagerOptions) {}

  /** Call on application launch. Never throws; a failed switch is logged and skipped (R28.3). */
  async onApplicationLaunch(): Promise<void> {
    let devices: ProfileDevice[];
    try {
      devices = [...this.opts.getDevices()];
    } catch (error) {
      this.opts.logger.warn(`Profile switch skipped, cannot list devices: ${describe(error)}`);
      return;
    }
    for (const device of devices) {
      if (!device.isConnected || device.type !== CLASSIC_DEVICE_TYPE) continue;
      try {
        await this.opts.switchToProfile(device.id, PROFILE_NAME);
      } catch (error) {
        this.opts.logger.warn(`Profile switch failed for device ${device.id}: ${describe(error)}`);
      }
    }
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
