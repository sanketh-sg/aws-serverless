import { CognitoJwtVerifier } from "aws-jwt-verify";
import type { APIGatewayTokenAuthorizerEvent, APIGatewayAuthorizerResult } from "aws-lambda";

const verifier = CognitoJwtVerifier.create({
  userPoolId: process.env.USER_POOL_ID!,
  clientId: process.env.APPLICATION_CLIENT_ID!,
  tokenUse: "id",
});
const ADMIN_GROUP = process.env.ADMIN_GROUP_NAME ?? "apiAdmins";

export const handler = async (event: APIGatewayTokenAuthorizerEvent): Promise<APIGatewayAuthorizerResult> => {
  let claims;
  try {
    claims = await verifier.verify(event.authorizationToken.replace(/^Bearer /i, ""));
  } catch {
    throw new Error("Unauthorized"); // API Gateway turns this exact message into a 401
  }

  // methodArn = arn:aws:execute-api:{region}:{account}:{apiId}/{stage}/{METHOD}/{path}
  const base = event.methodArn.split("/").slice(0, 2).join("/"); // arn:...:{apiId}/{stage}
  const groups = (claims["cognito:groups"] as string[] | undefined) ?? [];
  const isAdmin = groups.includes(ADMIN_GROUP);

  // Admins: everything. Regular users: only their own /users/{sub}.
  // Policy covers all allowed paths, so it is safe with authorizer caching on.
  const Resource = isAdmin ? [`${base}/*/users`, `${base}/*/users/*`] : [`${base}/*/users/${claims.sub}`];

  return {
    principalId: claims.sub,
    policyDocument: {
      Version: "2012-10-17",
      Statement: [{ Action: "execute-api:Invoke", Effect: "Allow", Resource }],
    },
    context: { userId: claims.sub, isAdmin: String(isAdmin) },
  };
};
