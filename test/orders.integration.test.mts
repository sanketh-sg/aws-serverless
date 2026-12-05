// Integration tests for the Orders API: real HTTP calls to what you deployed.
// Creates a temporary user, and deletes the user and their orders at the end.
// Needs the AWS CLI logged in, and env vars ORDERS_API, POOL, CLIENT (see GUIDE-module3.md).
// Run: pnpm test:orders:integration
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { aws, caller, createUser, deleteUsers, subOf } from "./helpers.mts";

const { ORDERS_API, ORDERS_TABLE = "ws-Orders" } = process.env;
if (!ORDERS_API) throw new Error("Set ORDERS_API first");
const call = caller(ORDERS_API);

let token: string, userId: string;
const orderIds: string[] = []; // orders to delete at the end

before(() => {
  token = createUser();
  userId = subOf(token);
});

after(() => {
  deleteUsers();
  for (const orderId of orderIds) {
    const key = JSON.stringify({ userId: { S: userId }, orderId: { S: orderId } });
    aws("dynamodb", "delete-item", "--table-name", ORDERS_TABLE, "--key", key);
  }
});

const newOrder = () => {
  const orderId = randomUUID();
  orderIds.push(orderId);
  return {
    orderId,
    restaurantId: 1,
    orderItems: [
      { id: 1, name: "Spaghetti", price: 9.99, quantity: 1 },
      { id: 2, name: "Pizza - SMALL", price: 4.99, quantity: 2 },
    ],
    totalAmount: 19.97,
  };
};

// Writes an order straight into the table, for states the API cannot create
const putOrder = (status: string, orderTime: string) => {
  const { orderId } = newOrder();
  const data = { M: { status: { S: status }, orderTime: { S: orderTime } } };
  const item = JSON.stringify({ userId: { S: userId }, orderId: { S: orderId }, data });
  aws("dynamodb", "put-item", "--table-name", ORDERS_TABLE, "--item", item);
  return orderId;
};

const order = newOrder();

test("no token: should not have access to orders", async () => {
  assert.equal((await call("POST", "/orders")).status, 401);
});

test("should add a new order", async () => {
  const res = await call("POST", "/orders", token, order);
  assert.equal(res.status, 200);
  assert.equal(res.body.status, "PLACED");
});

test("should get the order", async () => {
  const res = await call("GET", `/orders/${order.orderId}`, token);
  assert.equal(res.status, 200);
  assert.equal(res.body.totalAmount, 19.97);
  assert.equal(res.body.orderItems.length, 2);
});

test("should list the order", async () => {
  const { body } = await call("GET", "/orders", token);
  assert.deepEqual(body.orders.map((o: any) => o.orderId), [order.orderId]);
});

test("should edit the order", async () => {
  const changed = { orderItems: [...order.orderItems, { id: 3, name: "Salad", price: 6, quantity: 1 }], totalAmount: 25.97 };
  const res = await call("PUT", `/orders/${order.orderId}`, token, changed);
  assert.equal(res.status, 200);
  assert.equal(res.body.totalAmount, 25.97);
  assert.equal(res.body.orderItems.length, 3);
});

test("should cancel the order", async () => {
  const res = await call("DELETE", `/orders/${order.orderId}`, token);
  assert.equal(res.status, 200);
  assert.equal(res.body.status, "CANCELED");
});

test("should not cancel an order the restaurant has acknowledged", async () => {
  const orderId = putOrder("ACKNOWLEDGED", new Date().toISOString());
  assert.equal((await call("DELETE", `/orders/${orderId}`, token)).status, 400);
});

test("should not cancel an order older than 10 minutes", async () => {
  const orderId = putOrder("PLACED", new Date(Date.now() - 11 * 60 * 1000).toISOString());
  assert.equal((await call("DELETE", `/orders/${orderId}`, token)).status, 400);
});

test("sending the same order three times should create it once", async () => {
  const before = (await call("GET", "/orders", token)).body.orders.length;
  const retried = newOrder();
  const first = await call("POST", "/orders", token, retried);
  assert.equal(first.status, 200);
  assert.deepEqual(await call("POST", "/orders", token, retried), first);
  assert.deepEqual(await call("POST", "/orders", token, retried), first);
  assert.equal((await call("GET", "/orders", token)).body.orders.length, before + 1);
});
