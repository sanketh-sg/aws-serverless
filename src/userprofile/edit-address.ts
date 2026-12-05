// Runs when an "address.updated" event reaches the address bus.
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type { EventBridgeEvent } from "aws-lambda";
import { db, TableName, addressFields } from "./lib/db.ts";

export const handler = async (event: EventBridgeEvent<"address.updated", Record<string, string>>) => {
  const { userId, addressId } = event.detail;
  const fields = addressFields(event.detail);
  try {
    await db.send(
      new UpdateCommand({
        TableName,
        Key: { user_id: userId, address_id: addressId },
        UpdateExpression: "SET line1 = :line1, line2 = :line2, city = :city, stateProvince = :stateProvince, postal = :postal",
        ConditionExpression: "attribute_exists(address_id)", // without it, an unknown id would create a new address
        ExpressionAttributeValues: Object.fromEntries(Object.entries(fields).map(([k, v]) => [`:${k}`, v])),
      }),
    );
    console.log(`Updated address ${addressId} for user ${userId}`);
  } catch (err) {
    // Retrying cannot make the address exist, so log it and stop. Any other error is thrown, and Lambda retries.
    if ((err as Error).name !== "ConditionalCheckFailedException") throw err;
    console.warn(`Address ${addressId} not found for user ${userId}, nothing updated`);
  }
};
