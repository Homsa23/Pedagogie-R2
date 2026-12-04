import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import swaggerUi from "swagger-ui-express";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const SPEC_PATH = path.join(ROOT, "..", "docs", "openapi.yaml");

export function loadSpec() {
  return YAML.parse(fs.readFileSync(SPEC_PATH, "utf8"));
}

export function mountSwagger(app) {
  const spec = loadSpec();
  app.get("/docs/openapi.yaml", (_req, res) => {
    res.type("application/yaml").send(fs.readFileSync(SPEC_PATH, "utf8"));
  });
  app.use(
    "/docs",
    swaggerUi.serve,
    swaggerUi.setup(spec, {
      customSiteTitle: "PUI — R2 Pédagogie · API",
      swaggerOptions: { persistAuthorization: true, docExpansion: "list" },
    }),
  );
}
