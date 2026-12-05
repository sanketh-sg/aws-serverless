// GET /orders/{orderId}
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { reply, getUserId, getOrder } from "orders-utils/index.mjs";

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const order = await getOrder(getUserId(event), event.pathParameters!.orderId!);
  return order ? reply(200, order) : reply(404, { message: "Order not found" });
};
