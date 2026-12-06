// Unit tests for the order status Lambda (Module 5), with DynamoDB faked. No AWS needed.
// Run: pnpm test:status
import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

process.env.AWS_REGION = "us-east-1";
process.env.TABLE_NAME = "ws-Orders";

const { handler } = await import("../src/orders/update-status.ts");

// The Orders table: { userId, orderId, data: { status, ... } }
const orders = new Map<string, any>();
const id = (k: any) => `${k.userId}/${k.orderId}`;
mock.method(DynamoDBDocumentClient.prototype as any, "send", async (cmd: any) => {
  const { Key, ExpressionAttributeValues: values } = cmd.input;
  if (cmd.constructor.name !== "UpdateCommand") throw new Error(`Unexpected command ${cmd.constructor.name}`);
  const order = orders.get(id(Key));
  if (!order) throw Object.assign(new Error("refused"), { name: "ConditionalCheckFailedException" });
  order.data.status = values[":status"];
  return {};
});

beforeEach(() => {
  orders.clear();
  orders.set("user-1/o1", { userId: "user-1", orderId: "o1", data: { orderId: "o1", status: "PLACED", totalAmount: 5 } });
});

const update = (data: object) => handler({ detail: { data } } as any);

test("an order.updated event changes only the status", async () => {
  await update({ userId: "user-1", orderId: "o1", status: "IN-PROCESS", totalAmount: 999 });
  assert.deepEqual(orders.get("user-1/o1").data, { orderId: "o1", status: "IN-PROCESS", totalAmount: 5 });
});

test("an update for an order that does not exist creates nothing and does not throw", async () => {
  await update({ userId: "user-2", orderId: "o1", status: "IN-PROCESS" });
  assert.equal(orders.size, 1);
  assert.equal(orders.get("user-1/o1").data.status, "PLACED");
});

test("an event without user, order or status is dropped", async () => {
  await update({ orderId: "o1", status: "IN-PROCESS" });
  await update({ userId: "user-1", orderId: "o1" });
  await handler({ detail: {} } as any);
  assert.equal(orders.get("user-1/o1").data.status, "PLACED");
});
