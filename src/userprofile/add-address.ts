// Runs when an "address.added" event reaches the address bus. Nobody waits for the answer.
import { randomUUID } from "node:crypto";
import { PutCommand } from "@aws-sdk/lib-dynamodb";
import type { EventBridgeEvent } from "aws-lambda";
import { db, TableName, addressFields } from "./lib/db.ts";

export const handler = async (event: EventBridgeEvent<"address.added", Record<string, string>>) => {
  const { userId } = event.detail;
  const address_id = randomUUID();
  await db.send(new PutCommand({ TableName, Item: { user_id: userId, address_id, ...addressFields(event.detail) } }));
  console.log(`Saved address ${address_id} for user ${userId}`);
};
