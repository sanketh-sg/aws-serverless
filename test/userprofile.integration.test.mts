// Integration tests for the User Profile API (Module 4): real HTTP calls to what you deployed.
// Writes are asynchronous, so after each one the tests poll GET until the change shows up.
// Needs the AWS CLI logged in, and env vars PROFILE_API, POOL, CLIENT (see GUIDE-module4.md).
// Run: pnpm test:profile:integration
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { caller, createUser, deleteUsers } from "./helpers.mts";

const { PROFILE_API } = process.env;
if (!PROFILE_API) throw new Error("Set PROFILE_API first");
const call = caller(PROFILE_API);

let token: string;
before(() => { token = createUser(); });
// ponytail: if a test fails halfway its rows stay in the tables, under a user id that no longer exists
after(deleteUsers);

// Calls GET `path` until `check` is happy with the answer, for up to 10 seconds
const eventually = async (path: string, check: (body: any) => boolean) => {
  for (let i = 0; i < 20; i++) {
    const { body } = await call("GET", path, token);
    if (check(body)) return body;
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.fail(`GET ${path} never showed the change`);
};

const address = { line1: "4566 Main", line2: "Suite 200", city: "Seattle", stateProvince: "WA", postal: "12345" };
let addressId: string;

test("no token: should not have access", async () => {
  assert.equal((await call("GET", "/address")).status, 401);
  assert.equal((await call("GET", "/favorite")).status, 401);
});

test("an address with missing fields is refused by API Gateway", async () => {
  assert.equal((await call("POST", "/address", token, { city: "Seattle" })).status, 400);
});

test("should add an address", async () => {
  assert.equal((await call("POST", "/address", token, address)).status, 200);
  const { addresses } = await eventually("/address", (b) => b.addresses.length === 1);
  assert.equal(addresses[0].line1, address.line1);
  addressId = addresses[0].address_id;
});

test("should update the address", async () => {
  assert.equal((await call("PUT", `/address/${addressId}`, token, { ...address, city: "Tacoma" })).status, 200);
  await eventually("/address", (b) => b.addresses[0]?.city === "Tacoma");
});

test("should delete the address", async () => {
  assert.equal((await call("DELETE", `/address/${addressId}`, token)).status, 200);
  await eventually("/address", (b) => b.addresses.length === 0);
});

const restaurantId = randomUUID();

test("should add a favorite", async () => {
  assert.equal((await call("POST", "/favorite", token, { restaurantId })).status, 200);
  await eventually("/favorite", (b) => b.favorites.some((f: any) => f.restaurant_id === restaurantId));
});

test("should delete the favorite", async () => {
  assert.equal((await call("DELETE", `/favorite/${restaurantId}`, token)).status, 200);
  await eventually("/favorite", (b) => b.favorites.length === 0);
});
