import { createStart, createCsrfMiddleware, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
import { enforceHttpsAndCors, withSecurityHeaders } from "./lib/security-headers";

const securityMiddleware = createMiddleware().server(async ({ next, request }) => {
  const earlyResponse = enforceHttpsAndCors(request);
  if (earlyResponse) {
    return withSecurityHeaders(earlyResponse, request);
  }
  const result = await next();
  return {
    ...result,
    response: withSecurityHeaders(result.response, request),
  };
});

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

// Protect all server functions against cross-site requests.
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

export const startInstance = createStart(() => ({
  requestMiddleware: [securityMiddleware, errorMiddleware, csrfMiddleware],
}));
