import assert from "node:assert/strict";
import test from "node:test";
import {
  createPairingCode,
  discoverLanNetworks,
  isPeerOnLan,
  PairingRateLimiter,
} from "./lan-sharing.ts";

const interfaces = {
  ethernet: [
    {
      address: "192.168.1.14",
      netmask: "255.255.255.0",
      family: "IPv4",
      mac: "00:00:00:00:00:01",
      internal: false,
      cidr: "192.168.1.14/24",
    },
    {
      address: "127.0.0.1",
      netmask: "255.0.0.0",
      family: "IPv4",
      mac: "00:00:00:00:00:00",
      internal: true,
      cidr: "127.0.0.1/8",
    },
    {
      address: "203.0.113.20",
      netmask: "255.255.255.0",
      family: "IPv4",
      mac: "00:00:00:00:00:02",
      internal: false,
      cidr: "203.0.113.20/24",
    },
    {
      address: "fe80::1",
      netmask: "ffff:ffff:ffff:ffff::",
      family: "IPv6",
      mac: "00:00:00:00:00:03",
      internal: false,
      cidr: "fe80::1/64",
    },
  ],
};

test("LAN discovery includes usable private IPv4 interfaces and excludes loopback, public, and IPv6", () => {
  const networks = discoverLanNetworks(interfaces);

  assert.equal(networks.length, 1);
  assert.equal(networks[0]?.address, "192.168.1.14");
  assert.equal(networks[0]?.netmask, "255.255.255.0");
  assert.equal(networks[0]?.prefixLength, 24);
  assert.equal(networks[0]?.host, "192.168.1.14");
});

test("LAN discovery degrades to no interfaces when OS enumeration fails", () => {
  assert.deepEqual(
    discoverLanNetworks(undefined, () => {
      throw new Error("Interface enumeration failed");
    }),
    [],
  );
});

test("LAN peer validation accepts only addresses on a discovered subnet", () => {
  const networks = discoverLanNetworks(interfaces);

  assert.equal(isPeerOnLan("192.168.1.87", networks), true);
  assert.equal(isPeerOnLan("::ffff:192.168.1.87", networks), true);
  assert.equal(isPeerOnLan("203.0.113.23", networks), false);
  assert.equal(isPeerOnLan("192.168.2.87", networks), false);
  assert.equal(isPeerOnLan("10.0.0.7", networks), false);
});

test("pairing codes contain exactly eight decimal digits", () => {
  assert.match(createPairingCode(), /^\d{8}$/);
});

test("pairing attempts are limited per peer in a rolling 60-second window", () => {
  const limiter = new PairingRateLimiter();

  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal(limiter.allow("192.168.1.20", 1_000 + attempt), true);
  }
  assert.equal(limiter.allow("192.168.1.20", 20_000), false);
  assert.equal(limiter.allow("192.168.1.21", 20_000), true);
  assert.equal(limiter.allow("192.168.1.20", 61_000), true);
});
