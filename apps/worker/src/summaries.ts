// Summary job: picks which incidents get summarized and writes the result back
// The model call itself lives in @project/services/summarize.
// Behavior: docs/specs/incidents/ai-incident-summary.md
import { prisma } from "@project/db";
import { summarizeIncident, briefIncident } from "@project/services";
import { log } from "@project/log";

export const SUMMARY_INTERVAL_MS = 5 * 60_000;
const BATCH_SIZE = 20;
const MIN_BRIEF_DESCRIPTION_CHARS = 200;

// A 401 or a 429 ends the whole round, briefs included: the brief phase would
// only put the same rejected key in front of the same gateway.
type RoundStop = "auth" | "rate_limited" | null;

async function runSummaryPhase(): Promise<{ summarized: number; failed: number; stop: RoundStop }> {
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
            return { summarized, failed, stop: "auth" };
        }
        if(result.reason === "rate_limited") {
            log.warn({ id: incident.id}, "summary rate limited - ending round");
            return { summarized, failed, stop: "rate_limited" };
        }
        log.warn({ id: incident.id, reason: result.reason }, "summary failed - will retry");
    }

    return { summarized, failed, stop: null };
}

// Brief-eligible: ACTIVE or INVESTIGATING, no brief yet, and enough source text
// to ground one. Raw SQL because Prisma cannot filter on a text column's length.
// Claim order matches the summary claim: never attempted first, newest first.
async function claimBriefIds(limit: number): Promise<string[]> {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
        SELECT i."id"
          FROM "Incident" i
         WHERE i."aiBrief" IS NULL
           AND i."status" IN ('ACTIVE', 'INVESTIGATING')
           AND (
                EXISTS (SELECT 1 FROM "IncidentUpdate" u WHERE u."incidentId" = i."id")
                OR length(i."description") >= ${MIN_BRIEF_DESCRIPTION_CHARS}
           )
         ORDER BY i."aiBriefAt" ASC NULLS FIRST, i."createdAt" DESC
         LIMIT ${limit}
    `;
    return rows.map((row) => row.id);
}

async function runBriefPhase(): Promise<{ briefed: number; briefsFailed: number }> {
    let briefed = 0;
    let briefsFailed = 0;

    const ids = await claimBriefIds(BATCH_SIZE);
    if (ids.length === 0) return { briefed, briefsFailed };

    // The claim gives ids; this reads those rows and their reports in one query.
    const incidents = await prisma.incident.findMany({
        where: { id: { in: ids } },
        select: {
            id: true,
            title: true,
            description: true,
            category: true,
            severity: true,
            updates: {
                select: { message: true },
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            },
        },
    });

    // findMany does not keep the claim's order, so put it back.
    incidents.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));

    for (const incident of incidents) {
        const result = await briefIncident({
            title: incident.title,
            description: incident.description,
            category: incident.category,
            severity: incident.severity,
            updates: incident.updates.map((update) => update.message),
        });

        if (result.ok) {
            await prisma.incident.update({
                where: { id: incident.id },
                data: { aiBrief: result.text, aiBriefAt: new Date() },
            });
            briefed++;
            continue;
        }

        // No gateway configured. The stand-in writes no brief, so there is
        // nothing to retry and no attempt worth recording against these rows.
        if (result.reason === "disabled") break;

        // Record the attempt so this incident moves to the back of the queue
        await prisma.incident.update({
            where: { id: incident.id },
            data: { aiBriefAt: new Date() },
        });
        briefsFailed++;

        if (result.reason === "auth") {
            log.error({ id: incident.id }, "brief failed - gateway rejected the key, ending round");
            break;
        }
        if (result.reason === "rate_limited") {
            log.warn({ id: incident.id }, "brief rate limited - ending round");
            break;
        }
        log.warn({ id: incident.id, reason: result.reason }, "brief failed - will retry");
    }

    return { briefed, briefsFailed };
}

export async function runSummaryRound() {
    const { summarized, failed, stop } = await runSummaryPhase();

    // A failed brief never blocks a summary, so every summary this round could
    // write is already written by the time the brief claim runs.
    const { briefed, briefsFailed } = stop
        ? { briefed: 0, briefsFailed: 0 }
        : await runBriefPhase();

    log.info({ summarized, failed, briefed, briefsFailed}, "summary round done");
}

export function startSummaryLoop() {
    const tick = async () => {
        // The next round is scheduled in finally: a round that throws (a lost
        // database, say) must not take the loop down with it, and an unhandled
        // rejection here would end the worker process and its job polling too.
        try {
            await runSummaryRound();
        } catch (err) {
            log.error({ err: String(err) }, "summary round failed - will retry");
        } finally {
            setTimeout(tick, SUMMARY_INTERVAL_MS);
        }
    };
    void tick();
}
