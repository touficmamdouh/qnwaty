import { randomInt } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import { networkInterfaces } from "node:os";

export type LanNetwork = {
  address: string;
  netmask: string;
  prefixLength: number;
  host: string;
};

type LanInterface = {
  address: string;
  netmask: string;
  family: string | number;
  internal: boolean;
};

type LanInterfaces = Record<string, LanInterface[] | undefined>;

const PRIVATE_RANGES = [
  { start: 0x0a000000, end: 0x0affffff, minimumPrefix: 8 },
  { start: 0xac100000, end: 0xac1fffff, minimumPrefix: 12 },
  { start: 0xc0a80000, end: 0xc0a8ffff, minimumPrefix: 16 },
] as const;

function ipv4Number(address: string): number | null {
  if (!isIPv4(address)) return null;
  return address
    .split(".")
    .reduce((value, octet) => value * 256 + Number(octet), 0);
}

function privateRange(address: number) {
  return PRIVATE_RANGES.find(
    (range) => address >= range.start && address <= range.end,
  );
}

function prefixFromNetmask(netmask: string): number | null {
  const value = ipv4Number(netmask);
  if (value === null) return null;
  const bits = value.toString(2).padStart(32, "0");
  if (bits.includes("01")) return null;
  return (bits.match(/1/g) ?? []).length;
}

function ipv4FromSocketAddress(address: string): string | null {
  if (isIPv4(address)) return address;
  if (!isIPv6(address)) return null;
  const mapped = /^::ffff:(.+)$/i.exec(address)?.[1];
  if (!mapped) return null;
  if (isIPv4(mapped)) return mapped;

  const words = mapped.split(":");
  if (words.length !== 2 || words.some((word) => !/^[\da-f]{1,4}$/i.test(word))) {
    return null;
  }
  const high = Number.parseInt(words[0]!, 16),
    low = Number.parseInt(words[1]!, 16);
  return [high >>> 8, high & 255, low >>> 8, low & 255].join(".");
}

export function discoverLanNetworks(
  interfaces?: LanInterfaces,
  interfaceSource: () => LanInterfaces = () =>
    networkInterfaces() as LanInterfaces,
): LanNetwork[] {
  let available: LanInterfaces;
  try {
    available = interfaces ?? interfaceSource();
  } catch {
    return [];
  }
  const found = new Map<string, LanNetwork>();
  for (const entries of Object.values(available)) {
    for (const entry of entries ?? []) {
      if (entry.internal || (entry.family !== "IPv4" && entry.family !== 4)) {
        continue;
      }
      const address = ipv4Number(entry.address),
      range = address === null ? undefined : privateRange(address),
        prefixLength = prefixFromNetmask(entry.netmask);
      if (
        address === null ||
        !range ||
        prefixLength === null ||
        prefixLength < range.minimumPrefix
      ) {
        continue;
      }
      found.set(entry.address, {
        address: entry.address,
        netmask: entry.netmask,
        prefixLength,
        host: entry.address,
      });
    }
  }
  return [...found.values()];
}

export function isPeerOnLan(
  remoteAddress: string,
  networks: readonly LanNetwork[],
): boolean {
  const normalized = ipv4FromSocketAddress(remoteAddress),
    peer = normalized === null ? null : ipv4Number(normalized);
  if (peer === null || !privateRange(peer)) return false;

  return networks.some((network) => {
    const local = ipv4Number(network.address),
      prefixLength = prefixFromNetmask(network.netmask);
    if (
      local === null ||
      !privateRange(local) ||
      prefixLength === null ||
      prefixLength < privateRange(local)!.minimumPrefix ||
      prefixLength !== network.prefixLength
    ) {
      return false;
    }
    const mask = (0xffffffff << (32 - prefixLength)) >>> 0;
    return ((peer & mask) >>> 0) === ((local & mask) >>> 0);
  });
}

export function createPairingCode(): string {
  return randomInt(0, 100_000_000).toString().padStart(8, "0");
}

export class PairingRateLimiter {
  private readonly attempts = new Map<string, number[]>();

  allow(peerAddress: string, now = Date.now()): boolean {
    const cutoff = now - 60_000,
      recent = (this.attempts.get(peerAddress) ?? []).filter(
        (timestamp) => timestamp > cutoff,
      );
    if (recent.length >= 5) {
      this.attempts.set(peerAddress, recent);
      return false;
    }
    recent.push(now);
    this.attempts.set(peerAddress, recent);
    return true;
  }
}
