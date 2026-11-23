// apps/web/instrumentation.node.ts
import { useMicrosoftOpenTelemetry } from "@microsoft/opentelemetry";

const connectionString = process.env.APPLICATIONINSIGHTS_CONNECTION_STRING;

if (connectionString) {
  useMicrosoftOpenTelemetry({ azureMonitor: { azureMonitorExporterOptions: { connectionString } } });
} else if (process.env.TELEMETRY_TO_CONSOLE === "1") {
  useMicrosoftOpenTelemetry({ enableConsoleExporters: true });
}