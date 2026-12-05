// Unit tests for the User Profile Lambdas (Module 4), with DynamoDB faked. No AWS needed.
// Run: pnpm test:profile
import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

process.env.AWS_REGION = "us-east-1";
process.env.TABLE_NAME = "ws-test";

const { handler: addAddress } = await import("../src/userprofile/add-address.ts");
const { handler: editAddress } = await import("../src/userprofile/edit-address.ts");
const { handler: deleteAddress } = await import("../src/userprofile/delete-address.ts");
const { handler: listAddresses } = await import("../src/userprofile/list-addresses.ts");
const { handler: listFavorites } = await import("../src/userprofile/list-favorites.ts");
const { handler: processFavorites } = await import("../src/userprofile/process-favorites.ts");

// One fake table: items keyed by user + address or restaurant id
const items = new Map<string, any>();
const id = (k: any) => `${k.user_id}/${k.address_id ?? k.restaurant_id}`;
const db = mock.method(DynamoDBDocumentClient.prototype as any, "send", async (cmd: any) => {
  const { Item, Key, ConditionExpression, ExpressionAttributeValues: values } = cmd.input;
  switch (cmd.constructor.name) {
    case "PutCommand": items.set(id(Item), Item); return {};
    case "DeleteCommand": items.delete(id(Key)); return {};
    case "QueryCommand": return { Items: [...items.values()].filter((i) => i.user_id === values[":userId"]) };
    case "UpdateCommand": {
      const item = items.get(id(Key));
      if (!item && ConditionExpression) throw Object.assign(new Error("refused"), { name: "ConditionalCheckFailedException" });
      for (const [k, v] of Object.entries(values)) item[k.slice(1)] = v;
      return {};
    }
    default: throw new Error(`Unexpected command ${cmd.constructor.name}`);
  }
});

beforeEach(() => items.clear());

// What EventBridge, API Gateway and SQS send to the functions
const busEvent = (detail: object) => ({ detail }) as any;
const apiEvent = (user: string) => ({ requestContext: { authorizer: { claims: { sub: user } } } }) as any;
const message = (restaurantId: string, command: string, user = "user-1") => ({
  messageId: `m-${restaurantId}`,
  body: restaurantId,
  messageAttributes: { UserId: { stringValue: user }, CommandName: { stringValue: command } },
});
const list = async (handler: any, user = "user-1") => JSON.parse((await handler(apiEvent(user))).body);

const address = { line1: "4566 Main", line2: "Suite 200", city: "Seattle", stateProvince: "WA", postal: "12345" };

test("an added address is listed for its user only, without the user id", async () => {
  await addAddress(busEvent({ ...address, userId: "user-1", sneaky: "x" }));
  const { addresses } = await list(listAddresses);
  assert.equal(addresses.length, 1);
  assert.deepEqual({ ...addresses[0], address_id: "id" }, { ...address, address_id: "id" });
  assert.deepEqual(await list(listAddresses, "user-2"), { addresses: [] });
});

test("an address can be edited, then deleted", async () => {
  await addAddress(busEvent({ ...address, userId: "user-1" }));
  const addressId = (await list(listAddresses)).addresses[0].address_id;
  await editAddress(busEvent({ ...address, city: "Tacoma", userId: "user-1", addressId }));
  assert.equal((await list(listAddresses)).addresses[0].city, "Tacoma");
  await deleteAddress(busEvent({ userId: "user-1", addressId }));
  assert.deepEqual(await list(listAddresses), { addresses: [] });
});

test("editing an address that does not exist creates nothing and does not throw", async () => {
  await editAddress(busEvent({ ...address, userId: "user-1", addressId: "nope" }));
  assert.equal(items.size, 0);
});

test("favorites are added and deleted from queue messages", async () => {
  const res = await processFavorites({ Records: [message("r1", "AddFavorite"), message("r2", "AddFavorite")] } as any);
  assert.deepEqual(res, { batchItemFailures: [] });
  await processFavorites({ Records: [message("r1", "DeleteFavorite")] } as any);
  assert.deepEqual(await list(listFavorites), { favorites: [{ restaurant_id: "r2" }] });
});

test("broken messages are dropped, not retried", async () => {
  const res = await processFavorites({ Records: [message("r1", "Oops"), message("r2", "AddFavorite", "")] } as any);
  assert.deepEqual(res, { batchItemFailures: [] });
  assert.equal(items.size, 0);
});

test("when DynamoDB fails, only that message is retried", async () => {
  db.mock.mockImplementationOnce(async () => { throw new Error("throttled"); });
  const res = await processFavorites({ Records: [message("r1", "AddFavorite"), message("r2", "AddFavorite")] } as any);
  assert.deepEqual(res, { batchItemFailures: [{ itemIdentifier: "m-r1" }] });
  assert.deepEqual(await list(listFavorites), { favorites: [{ restaurant_id: "r2" }] });
});
