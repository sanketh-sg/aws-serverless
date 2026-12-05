// GET /favorite
import type { APIGatewayProxyEvent } from "aws-lambda";
import { listForUser } from "./lib/db.ts";

export const handler = (event: APIGatewayProxyEvent) => listForUser(event, "favorites");
