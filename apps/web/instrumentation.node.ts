// apps/web/instrumentation.node.ts
import { useMicrosoftOpenTelemetry } from "@microsoft/opentelemetry";
import { PrismaInstrumentation } from "@prisma/instrumentation";

const connectionString = process.env.APPLICATIONINSIGHTS_CONNECTION_STRING;
const consoleOnly = !connectionString && process.env.TELEMETRY_TO_CONSOLE === "1";

if (connectionString) {
  useMicrosoftOpenTelemetry({ azureMonitor: { azureMonitorExporterOptions: { connectionString } } });
} else if (consoleOnly) {
  useMicrosoftOpenTelemetry({ enableConsoleExporters: true });
}

// Prisma's query engine calls the pg driver outside the request's async
// context, so pg's own spans start orphan traces. Prisma's instrumentation
// records each query (with db.query.text) inside the request's trace instead.
if (connectionString || consoleOnly) {
  new PrismaInstrumentation();
}
