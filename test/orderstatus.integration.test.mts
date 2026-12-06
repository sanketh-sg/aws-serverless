// Integration tests for Module 5: a restaurant event on the orders bus changes what the customer polls.
// Places a real order through the Orders API (Module 3), then sends events like a restaurant would.
// Needs the AWS CLI logged in, and env vars ORDERS_API, POOL, CLIENT (see GUIDE-module5.md).
// Run: pnpm test:status:integration
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { aws, caller, createUser, deleteUsers, subOf } from "./helpers.mts";

const { ORDERS_API, ORDERS_BUS = "ws-orders-bus", ORDERS_TABLE = "ws-Orders" } = process.env;
if (!ORDERS_API) throw new Error("Set ORDERS_API first");
const call = caller(ORDERS_API);

let token: string, userId: string;
const orderId = randomUUID();

before(async () => {
  token = createUser();
  userId = subOf(token);
  const order = { orderId, restaurantId: 1, orderItems: [{ id: 1, name: "Pizza", price: 5, quantity: 1 }], totalAmount: 5 };
  assert.equal((await call("POST", "/orders", token, order)).status, 200);
});

after(() => {
  deleteUsers();
  aws("dynamodb", "delete-item", "--table-name", ORDERS_TABLE, "--key", JSON.stringify({ userId: { S: userId }, orderId: { S: orderId } }));
});

// What a restaurant would send
const restaurantEvent = (data: object) => {
  const entries = [{ EventBusName: ORDERS_BUS, Source: "restaurant", DetailType: "order.updated", Detail: JSON.stringify({ data }) }];
  const { FailedEntryCount } = JSON.parse(aws("events", "put-events", "--entries", JSON.stringify(entries)));
  assert.equal(FailedEntryCount, 0);
};

// The customer's app: ask for the order every second until `check` is happy, for up to 10 seconds
const poll = async (path: string, check: (res: any) => boolean) => {
  for (let i = 0; i < 10; i++) {
    const res = await call("GET", path, token);
    if (check(res)) return res;
    await new Promise((r) => setTimeout(r, 1000));
  }
  assert.fail(`GET ${path} never showed the change`);
};

test("a new order starts as PLACED", async () => {
  assert.equal((await call("GET", `/orders/${orderId}`, token)).body.status, "PLACED");
});

test("the restaurant's update shows up when the customer polls", async () => {
  restaurantEvent({ userId, orderId, status: "IN-PROCESS" });
  const { body } = await poll(`/orders/${orderId}`, (res) => res.body.status === "IN-PROCESS");
  assert.equal(body.totalAmount, 5); // the rest of the order is untouched
});

test("an update for an order that does not exist does not create it", async () => {
  const ghost = randomUUID();
  restaurantEvent({ userId, orderId: ghost, status: "IN-PROCESS" });
  await new Promise((r) => setTimeout(r, 3000));
  assert.equal((await call("GET", `/orders/${ghost}`, token)).status, 404);
});
