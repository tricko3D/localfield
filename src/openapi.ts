export function openApiSpec(origin: string) {
  return {
    openapi: "3.1.0",
    info: {
      title: "LocalField",
      version: "1.0.0",
      description:
        "Agent-friendly API for submitting approved jobs to a private ComfyUI GPU. Sign in with OAuth, as MCP clients do. Scripts on the PC itself may use a key.",
    },
    servers: [{ url: origin }],
    components: {
      securitySchemes: {
        bearer: { type: "http", scheme: "bearer" },
      },
      schemas: {
        Error: {
          type: "object",
          required: ["ok", "error"],
          properties: {
            ok: { const: false },
            error: {
              type: "object",
              required: ["code", "message"],
              properties: {
                code: { type: "string" },
                message: { type: "string" },
                details: { type: "object" },
              },
            },
          },
        },
      },
    },
    security: [{ bearer: [] }],
    paths: {
      "/health": {
        get: {
          security: [],
          summary: "Liveness probe",
          responses: { "200": { description: "Gateway is up" } },
        },
      },
      "/openapi.json": {
        get: { security: [], summary: "This document", responses: { "200": { description: "OpenAPI spec" } } },
      },
      "/v1/uploads": {
        post: {
          summary: "Upload a picture (raw bytes) and get an upload:<id> for an image param",
          responses: { "201": { description: "Image reference" } },
        },
      },
      "/mcp": {
        post: { summary: "MCP endpoint (Streamable HTTP) with a browser sign-in", responses: { "200": { description: "OK" } } },
      },
      "/v1/me": {
        get: { summary: "Caller and quotas", responses: { "200": { description: "Current user" } } },
      },
      "/v1/create": {
        post: {
          summary: "Start a studio tool (image, edit, app, video, voice, 3d, cutout, enlarge) without knowing its template",
          responses: { "201": { description: "The started jobs" }, "400": { description: "Validation error" } },
        },
      },
      "/v1/templates": {
        get: {
          summary: "List enabled templates and each param schema",
          responses: { "200": { description: "Template catalog" } },
        },
      },
      "/v1/templates/{name}": {
        get: {
          summary: "Get one template schema",
          parameters: [{ name: "name", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Template" }, "404": { description: "Unknown template" } },
        },
      },
      "/v1/jobs": {
        get: { summary: "List your jobs", responses: { "200": { description: "Job list" } } },
        post: {
          summary: "Submit a job from a whitelisted template",
          parameters: [
            {
              name: "Idempotency-Key",
              in: "header",
              schema: { type: "string" },
              description: "Replay-safe submit key. The same user + key returns the original job.",
            },
            { name: "wait", in: "query", schema: { type: "boolean" } },
            { name: "timeout_ms", in: "query", schema: { type: "integer", default: 60000 } },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["template", "params"],
                  properties: {
                    template: { type: "string" },
                    params: { type: "object" },
                  },
                },
              },
            },
          },
          responses: {
            "200": { description: "Existing idempotent job" },
            "201": { description: "Job accepted into the gate queue" },
            "400": { description: "Validation error" },
            "403": { description: "Gate closed, blocked by the owner (USER_BLOCKED)" },
          },
        },
      },
      "/v1/jobs/{id}": {
        get: {
          summary: "Get job status",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Job" }, "404": { description: "Not found" } },
        },
      },
      "/v1/jobs/{id}/wait": {
        get: {
          summary: "Long-poll until the job finishes or the timeout elapses",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
            { name: "timeout_ms", in: "query", schema: { type: "integer", default: 60000 } },
          ],
          responses: { "200": { description: "Current job state, with timedOut flag" } },
        },
      },
      "/v1/jobs/{id}/outputs": {
        get: {
          summary: "List output files",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Outputs" } },
        },
      },
      "/v1/jobs/{id}/outputs/{filename}": {
        get: {
          summary: "Download one output image",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
            { name: "filename", in: "path", required: true, schema: { type: "string" } },
          ],
          responses: { "200": { description: "Image bytes" } },
        },
      },
    },
  };
}
