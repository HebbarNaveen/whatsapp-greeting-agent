
export interface Env {
  ENVIRONMENT: string;
}

export default {
  async fetch(
    request: Request,
    env: Env
  ): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return Response.json({
        status: "healthy",
        application: "WhatsApp Greeting Agent",
        environment: env.ENVIRONMENT
      });
    }

    return Response.json({
      message: "WhatsApp Greeting Agent API Gateway",
      version: "0.1.0"
    });
  }
} satisfies ExportedHandler<Env>;
