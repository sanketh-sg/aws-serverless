# Serverless food delivery backend on AWS

The backend of a food delivery app, built from serverless AWS services: API Gateway, Lambda (Node.js 22,
TypeScript), DynamoDB, Cognito, EventBridge and SQS. Each part uses a different integration pattern:

| Service | Pattern | How it works |
|---|---|---|
| Users | Synchronous, custom authorizer | Lambda authorizer checks the Cognito token; admins see everyone, users only themselves |
| Orders | Synchronous, idempotent | Placing the same order twice is safe (Powertools idempotency on `orderId`) |
| Order status | Event-driven + polling | Restaurants publish `order.updated` to EventBridge; the app polls `GET /orders/{orderId}` |
| Addresses | Asynchronous, API Gateway → EventBridge | Writes become events; a Lambda per event type stores them |
| Favorites | Asynchronous, API Gateway → SQS | Writes become queue messages, processed in batches with partial-failure retries |

![Architecture](architecture.png)

## APIs

Three REST APIs, all secured with a Cognito ID token in the `Authorization` header:

| API | Routes |
|---|---|
| Users | `GET`, `POST /users` · `GET`, `PUT`, `DELETE /users/{userid}` |
| Orders | `GET`, `POST /orders` · `GET`, `PUT`, `DELETE /orders/{orderId}` |
| Profile | `GET`, `POST /address` · `PUT`, `DELETE /address/{addressId}` · `GET`, `POST /favorite` · `DELETE /favorite/{restaurantId}` |

Request and response bodies, error codes and auth are described in [`openapi.yaml`](openapi.yaml) (OpenAPI 3.1).
To read it as docs:

- paste it into <https://editor.swagger.io>, or
- build a static page: `pnpm dlx --package=@redocly/cli redocly build-docs openapi.yaml -o docs/api.html`, then open `docs/api.html`.

## Build and test

```sh
pnpm install

pnpm build            # users + authorizer   → dist/
pnpm build:orders     # orders Lambdas       → dist/orders/
pnpm build:layer      # orders-utils layer   → dist/orders-utils-layer.zip
pnpm build:profile    # profile Lambdas      → dist/userprofile/

pnpm test; pnpm test:orders; pnpm test:profile; pnpm test:status   # unit tests, no AWS needed
```

Each has an integration twin that calls the deployed API: `test:integration`, `test:orders:integration`,
`test:profile:integration`, `test:status:integration`.
