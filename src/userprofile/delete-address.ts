// Runs when an "address.deleted" event reaches the address bus.
import { DeleteCommand } from "@aws-sdk/lib-dynamodb";
import type { EventBridgeEvent } from "aws-lambda";
import { db, TableName } from "./lib/db.ts";

export const handler = async (event: EventBridgeEvent<"address.deleted", Record<string, string>>) => {
  const { userId, addressId } = event.detail;
  await db.send(new DeleteCommand({ TableName, Key: { user_id: userId, address_id: addressId } }));
  console.log(`Deleted address ${addressId} for user ${userId}`);
};
