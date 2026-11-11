import { isValidReceiverToken } from "../receiver/phone-receiver";

export type ReceiverUrlSource = "local-hostname" | "lan-ipv4";

export interface ReceiverUrlInput {
  readonly receiverPort: number;
  readonly receiverToken: string;
  readonly localHostName?: string;
  readonly lanIpv4Addresses: readonly string[];
}

export interface ReceiverUrl {
  readonly host: string;
  readonly url: string;
  readonly source: ReceiverUrlSource;
}

export class NetworkIdentityUnavailable extends Error {
  constructor() {
    super("No usable local network identity is available");
    this.name = "NetworkIdentityUnavailable";
  }
}

export function isValidReceiverPort(port: unknown): port is number {
  return typeof port === "number" && Number.isInteger(port) && port >= 1 && port <= 65535;
}

/** Validates the single-label name returned by `scutil --get LocalHostName`. */
export function normalizeLocalHostName(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  let name = value.trim();
  if (name.endsWith(".")) name = name.slice(0, -1);
  if (name.toLowerCase().endsWith(".local")) name = name.slice(0, -6);
  if (!/^[A-Za-z0-9-]{1,63}$/.test(name)) return undefined;
  return `${name.toLowerCase()}.local`;
}

function parseIpv4(value: string): number[] | undefined {
  const parts = value.split(".");
  if (parts.length !== 4) return undefined;
  const octets = parts.map((part) => Number(part));
  if (
    octets.some((octet, index) =>
      !/^\d{1,3}$/.test(parts[index]!) || octet < 0 || octet > 255,
    )
  ) return undefined;
  return octets;
}

/** Excludes loopback, unspecified and link-local addresses from LAN fallback selection. */
export function isUsableLanIpv4(value: string): boolean {
  const octets = parseIpv4(value);
  if (octets === undefined) return false;
  if (octets[0] === 0 || octets[0] === 127) return false;
  if (octets[0] === 169 && octets[1] === 254) return false;
  if (octets[0]! >= 224) return false;
  return true;
}

function numericIpv4(value: string): number {
  const octets = parseIpv4(value)!;
  return (((octets[0]! * 256 + octets[1]!) * 256 + octets[2]!) * 256 + octets[3]!);
}

/** Returns the numerically smallest usable IPv4 address, independent of interface order. */
export function selectStableLanIpv4(addresses: readonly string[]): string | undefined {
  return [...new Set(addresses.filter(isUsableLanIpv4))]
    .sort((left, right) => numericIpv4(left) - numericIpv4(right))[0];
}

function assertUrlComponent(value: string, label: string): void {
  if (/[\u0000-\u001f\u007f\\/]/.test(value)) throw new Error(`Invalid receiver ${label}`);
}

export function resolveReceiverUrl(input: ReceiverUrlInput): ReceiverUrl {
  if (!isValidReceiverPort(input.receiverPort)) throw new Error("Invalid receiver port");
  if (!isValidReceiverToken(input.receiverToken)) throw new Error("Invalid receiver token");

  const localHost = normalizeLocalHostName(input.localHostName);
  if (localHost !== undefined) {
    assertUrlComponent(localHost, "host");
    return {
      host: localHost,
      url: `http://${localHost}:${input.receiverPort}/upload/${input.receiverToken}`,
      source: "local-hostname",
    };
  }

  const lanHost = selectStableLanIpv4(input.lanIpv4Addresses);
  if (lanHost === undefined) throw new NetworkIdentityUnavailable();
  assertUrlComponent(lanHost, "host");
  assertUrlComponent(input.receiverToken, "token");
  return {
    host: lanHost,
    url: `http://${lanHost}:${input.receiverPort}/upload/${input.receiverToken}`,
    source: "lan-ipv4",
  };
}
