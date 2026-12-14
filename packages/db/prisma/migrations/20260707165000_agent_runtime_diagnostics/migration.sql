ALTER TABLE "AgentRuntime" ADD COLUMN "diagnosticReport" JSONB;
ALTER TABLE "AgentRuntime" ADD COLUMN "lastDiagnosticAt" TIMESTAMP(3);
