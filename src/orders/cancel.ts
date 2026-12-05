// DELETE /orders/{orderId}: cancel, only while the order is PLACED and less than 10 minutes old
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { db, TableName, reply, getUserId, conditionFailed } from "orders-utils/index.mjs";

const TEN_MINUTES = 10 * 60 * 1000;

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  try {
    const { Attributes } = await db.send(
      new UpdateCommand({
        TableName,
        Key: { userId: getUserId(event), orderId: event.pathParameters!.orderId },
        UpdateExpression: "SET #data.#status = :canceled",
        ConditionExpression: "#data.#status = :placed AND #data.orderTime > :oldest",
        ExpressionAttributeNames: { "#data": "data", "#status": "status" }, // both are reserved words in DynamoDB
        ExpressionAttributeValues: {
          ":canceled": "CANCELED",
          ":placed": "PLACED",
          ":oldest": new Date(Date.now() - TEN_MINUTES).toISOString(), // same format as orderTime, so they compare correctly
        },
        ReturnValues: "ALL_NEW",
      }),
    );
    return reply(200, Attributes!.data);
  } catch (err) {
    if (conditionFailed(err)) {
      return reply(400, { message: "Only a PLACED order less than 10 minutes old can be canceled" });
    }
    throw err;
  }
};
