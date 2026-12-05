// PUT /orders/{orderId}: change the items and total, only while the order is still PLACED
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { db, TableName, reply, getUserId, parseOrder, conditionFailed } from "orders-utils/index.mjs";

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const order = parseOrder(event);
  if (!order) return reply(400, { message: "orderItems and totalAmount are required" });
  try {
    const { Attributes } = await db.send(
      new UpdateCommand({
        TableName,
        Key: { userId: getUserId(event), orderId: event.pathParameters!.orderId },
        UpdateExpression: "SET #data.orderItems = :items, #data.totalAmount = :total",
        ConditionExpression: "#data.#status = :placed",
        ExpressionAttributeNames: { "#data": "data", "#status": "status" }, // both are reserved words in DynamoDB
        ExpressionAttributeValues: { ":items": order.orderItems, ":total": order.totalAmount, ":placed": "PLACED" },
        ReturnValues: "ALL_NEW",
      }),
    );
    return reply(200, Attributes!.data);
  } catch (err) {
    if (conditionFailed(err)) return reply(400, { message: "Only an existing order with status PLACED can be edited" });
    throw err;
  }
};
