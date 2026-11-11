import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  NetworkIdentityUnavailable,
  normalizeLocalHostName,
  resolveReceiverUrl,
  selectStableLanIpv4,
} from "../src/qr/receiver-url";

const tokenArb = fc.stringMatching(/^[A-Za-z0-9_-]{1,32}$/);
const portArb = fc.integer({ min: 1, max: 65535 });

/** **Validates: Requirements 21.2, 21.3** */
describe("ReceiverUrlResolver", () => {
  it("prefers a validated lower-case .local hostname", () => {
    expect(resolveReceiverUrl({
      receiverPort: 9959,
      receiverToken: "persistent-token",
      localHostName: "Phantom-Mac.",
      lanIpv4Addresses: ["10.0.0.99"],
    })).toEqual({
      host: "phantom-mac.local",
      url: "http://phantom-mac.local:9959/upload/persistent-token",
      source: "local-hostname",
    });
  });

  it("uses the numerically smallest usable IPv4 fallback", () => {
    expect(selectStableLanIpv4([
      "192.168.1.20",
      "10.0.0.100",
      "127.0.0.1",
      "169.254.1.2",
      "10.0.0.2",
      "bad-address",
    ])).toBe("10.0.0.2");
    expect(resolveReceiverUrl({
      receiverPort: 9959,
      receiverToken: "same-token",
      localHostName: "not valid.local.name",
      lanIpv4Addresses: ["192.168.1.20", "10.0.0.2"],
    }).url).toBe("http://10.0.0.2:9959/upload/same-token");
  });

  it("rejects missing network identity instead of guessing a host", () => {
    expect(() => resolveReceiverUrl({
      receiverPort: 9959,
      receiverToken: "same-token",
      lanIpv4Addresses: ["127.0.0.1", "169.254.2.4"],
    })).toThrow(NetworkIdentityUnavailable);
  });

  it("rejects invalid hostname output and receiver components", () => {
    expect(normalizeLocalHostName("bad/name")).toBeUndefined();
    expect(() => resolveReceiverUrl({
      receiverPort: 0,
      receiverToken: "safe",
      lanIpv4Addresses: ["192.168.1.2"],
    })).toThrow("Invalid receiver port");
    expect(() => resolveReceiverUrl({
      receiverPort: 9959,
      receiverToken: "../secret",
      lanIpv4Addresses: ["192.168.1.2"],
    })).toThrow("Invalid receiver token");
  });

  it("keeps the exact tokenized URL stable for the same persisted inputs", () => {
    fc.assert(fc.property(portArb, tokenArb, (receiverPort, receiverToken) => {
      const input = {
        receiverPort,
        receiverToken,
        localHostName: undefined,
        lanIpv4Addresses: ["192.168.1.30", "10.0.0.9", "192.168.1.2"],
      } as const;
      const first = resolveReceiverUrl(input);
      const second = resolveReceiverUrl({ ...input, lanIpv4Addresses: [...input.lanIpv4Addresses].reverse() });
      expect(second).toEqual(first);
      expect(first.url).toBe(`http://${first.host}:${receiverPort}/upload/${receiverToken}`);
    }));
  });
});
