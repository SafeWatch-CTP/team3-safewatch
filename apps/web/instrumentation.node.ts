// apps/web/instrumentation.node.ts

// This file has no imports — it loads @microsoft/opentelemetry lazily so a
// broken transitive dep can't crash the server at boot. The empty export is
// what still marks it as a module, which top-level await requires.
export {};

const connectionString = process.env.APPLICATIONINSIGHTS_CONNECTION_STRING;
const consoleOnly = !connectionString && process.env.TELEMETRY_TO_CONSOLE === "1";

if (connectionString || consoleOnly) {
  const { useMicrosoftOpenTelemetry } = await import("@microsoft/opentelemetry");
  const { PrismaInstrumentation } = await import("@prisma/instrumentation");

  useMicrosoftOpenTelemetry(
    connectionString
      ? { azureMonitor: { azureMonitorExporterOptions: { connectionString } } }
      : { enableConsoleExporters: true }
  );

  // Prisma's query engine calls the pg driver outside the request's async
  // context, so pg's own spans start orphan traces. Prisma's instrumentation
  // records each query (with db.query.text) inside the request's trace instead.
  new PrismaInstrumentation();
}