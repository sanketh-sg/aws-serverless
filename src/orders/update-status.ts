// Module 5: runs when a restaurant puts an "order.updated" event on the orders bus.
// The customer's app sees the new status the next time it polls GET /orders/{orderId}.
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type { EventBridgeEvent } from "aws-lambda";
import { db, TableName, conditionFailed } from "orders-utils/index.mjs";

type Detail = { data?: { userId?: string; orderId?: string; status?: string } };

export const handler = async (event: EventBridgeEvent<"order.updated", Detail>) => {
  const { userId, orderId, status } = event.detail.data ?? {};
  // A broken event fails the same way every time, so retrying it is pointless
  if (!userId || !orderId || !status) {
    console.error("Dropped event: it needs data.userId, data.orderId and data.status", JSON.stringify(event.detail));
    return;
  }
  try {
    await db.send(
      new UpdateCommand({
        TableName,
        Key: { userId, orderId },
        UpdateExpression: "SET #data.#status = :status",
        ConditionExpression: "attribute_exists(orderId)", // without it, an unknown order would be created half-empty
        ExpressionAttributeNames: { "#data": "data", "#status": "status" },
        ExpressionAttributeValues: { ":status": status },
      }),
    );
    console.log(`Order ${orderId} of user ${userId} is now ${status}`);
  } catch (err) {
    if (!conditionFailed(err)) throw err; // anything else: Lambda retries
    console.warn(`Order ${orderId} not found for user ${userId}, nothing updated`);
  }
};
