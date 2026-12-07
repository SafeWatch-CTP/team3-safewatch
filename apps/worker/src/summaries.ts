// Summary job: picks which incidents get summarized and writes the result back
// The model call itself lives in @project/services/summarize.
// Behavior: docs/specs/incidents/ai-incident-summary.md
import { prisma } from "@project/db";
import { summarizeIncident, type SummaryInput } from "@project/services";
import { log } from "@project/log";

export const SUMMARY_INTERVAL_MS = 5 * 60_000;
const BATCH_SIZE = 20;

export async function runSummaryRound() {
    const incidents = await prisma.incident.findMany({
        where: { aiSummary: null },
        orderBy: [
            { aiSummaryAt: { sort: "asc", nulls: "first" } }, 
            { createdAt: "desc" },
        ],
        take: BATCH_SIZE,
    });

    let summarized = 0;
    let failed = 0;

    for(const incident of incidents) {
        const result = await summarizeIncident({
            title: incident.title,
            description: incident.description,
            category: incident.category,
            severity: incident.severity,
        });

        if(result.ok) {
            await prisma.incident.update({
                where: { id: incident.id },
                data: { aiSummary: result.text, aiSummaryAt: new Date() },
            });
            summarized++;
            continue;
        }

        // Failure: record the attempt so this incident moves to the back of the queue
        await prisma.incident.update({
            where: { id: incident.id },
            data: { aiSummaryAt: new Date() },
        });
        failed++;

        if(result.reason === "auth") {
            log.error({ id: incident.id}, "summary failed - gateway rejected the key, ending round");
            break;
        }
        if(result.reason === "rate_limited") {
            log.warn({ id: incident.id}, "summary rate limited - ending round");
            break;
        }
        log.warn({ id: incident.id, reason: result.reason }, "summary failed - will retry");
    }
    
    log.info({ summarized, failed}, "summary round done");
}

export function startSummaryLoop() {
    const tick = async () => {
        await runSummaryRound();
        setTimeout(tick, SUMMARY_INTERVAL_MS);
    };
    void tick();
}
