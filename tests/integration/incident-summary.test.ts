import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const summarizeIncident = vi.fn();
const briefIncident = vi.fn();
vi.mock("../../packages/services/src/index", () => ({ summarizeIncident, briefIncident }));

// AI incident summaries: docs/specs/incidents/ai-incident-summary.md
describe("summary round", () => { 
    let prisma: any;
    let runSummaryRound: any;
    let startSummaryLoop: any;
    let SUMMARY_INTERVAL_MS: number;

    beforeAll(async () => {
        process.env.PGLITE_DATA_DIR = "memory://";
        delete process.env.DATABASE_URL;
        prisma = (await import("@project/db")).prisma;
        ({ runSummaryRound, startSummaryLoop, SUMMARY_INTERVAL_MS } = await import(
            "../../apps/worker/src/summaries"
        ));
    });

    beforeEach(async () => {
        await prisma.incident.deleteMany();
        summarizeIncident.mockReset();
        briefIncident.mockReset();
    });

    it("writes the summary and the timestamp on success", async () => {
        await prisma.incident.create({
            data: {
                title: "Traffic Signal Condition - Controller",
                severity: "LOW",
                latitude: 40.7,
                longitude: -74.0,
            },
        });
        summarizeIncident.mockResolvedValue({ ok: true, text: "A traffic signal controller is not working" });

        await runSummaryRound();

        const row = await prisma.incident.findFirst();
        expect(row.aiSummary).toBe("A traffic signal controller is not working");
        expect(row.aiSummaryAt).toBeInstanceOf(Date);
    });

    it("records the attempt but writes no summary when the call fails", async() => {
        await prisma.incident.create({
            data: { title: "Damaged Tree", severity: "LOW", latitude: 40.7, longitude: -74.0},
        });
        summarizeIncident.mockResolvedValue({ ok: false, reason: "transient"});

        await runSummaryRound();

        const row = await prisma.incident.findFirst();
        expect(row.aiSummary).toBeNull();
        expect(row.aiSummaryAt).toBeInstanceOf(Date);
    });

    it("skips incidents that already have a summary", async () => {
        await prisma.incident.create({
            data: {
                title: "Already done",
                severity: "LOW",
                latitude: 40.7,
                longitude: -74.0,
                aiSummary: "An existing summary.",
                aiSummaryAt: new Date(),
            },
        });

        await runSummaryRound();

        expect(summarizeIncident).not.toHaveBeenCalled();
    });

    it("ends the round early when the gateway rate limits", async () => {
        for (let i = 0; i < 3; i++) {
            await prisma.incident.create({
                data: { title: `Incident ${i}`, severity: "LOW", latitude: 40.7, longitude: -74.0 },
            });
        }
        summarizeIncident.mockResolvedValue({ ok: false, reason: "rate_limited" });

        await runSummaryRound();

        expect(summarizeIncident).toHaveBeenCalledTimes(1);
        expect(await prisma.incident.count({ where: { aiSummaryAt: null } })).toBe(2);
    });



    // Spec: "A round claims at most 20" and the claim order that follows it.
    it("summarizes at most 20 incidents in one round", async () => {
        for (let i = 0; i < 21; i++) {
            await prisma.incident.create({
                data: { title: `Incident ${i}`, severity: "LOW", latitude: 40.7, longitude: -74.0 },
            });
        }
        summarizeIncident.mockResolvedValue({ ok: true, text: "A summary." });

        await runSummaryRound();

        expect(summarizeIncident).toHaveBeenCalledTimes(20);
        expect(await prisma.incident.count({ where: { aiSummary: null } })).toBe(1);
    });

    it("claims never-attempted incidents newest first, then the one attempted longest ago", async () => {
        await prisma.incident.create({
            data: {
                title: "attempted before",
                severity: "LOW", latitude: 40.7, longitude: -74.0,
                createdAt: new Date("2026-12-03T00:00:00Z"),
                aiSummaryAt: new Date("2026-12-03T00:00:00Z"),
            },
        });
        await prisma.incident.create({
            data: {
                title: "older, never attempted",
                severity: "LOW", latitude: 40.7, longitude: -74.0,
                createdAt: new Date("2026-12-01T00:00:00Z"),
            },
        });
        await prisma.incident.create({
            data: {
                title: "newest, never attempted",
                severity: "LOW", latitude: 40.7, longitude: -74.0,
                createdAt: new Date("2026-12-02T00:00:00Z"),
            },
        });
        summarizeIncident.mockResolvedValue({ ok: true, text: "A summary." });

        await runSummaryRound();

        expect(summarizeIncident.mock.calls.map((call) => call[0].title)).toEqual([
            "newest, never attempted",
            "older, never attempted",
            "attempted before",
        ]);
    });

    // The brief claim is separate from the summary claim: it only takes ACTIVE or
    // INVESTIGATING incidents with enough source text to ground a brief.
    // Spec: "Detailed brief", docs/specs/incidents/ai-incident-summary.md
    describe("brief claim", () => {
        // These rows are already summarized, so the summary phase claims nothing
        // and each test is only exercising the brief claim.
        async function createIncident(data: Record<string, unknown>) {
            return prisma.incident.create({
                data: {
                    title: "Flood Warning",
                    severity: "HIGH",
                    latitude: 40.7,
                    longitude: -74.0,
                    aiSummary: "A flood warning is in effect.",
                    aiSummaryAt: new Date(),
                    ...data,
                },
            });
        }

        it("writes the brief and the timestamp for an ACTIVE incident with a report", async () => {
            await createIncident({
                status: "ACTIVE",
                updates: { create: [{ message: "Water over the roadway at Route 9." }] },
            });
            briefIncident.mockResolvedValue({ ok: true, text: "Flooding is reported on Route 9." });

            await runSummaryRound();

            const row = await prisma.incident.findFirst();
            expect(row.aiBrief).toBe("Flooding is reported on Route 9.");
            expect(row.aiBriefAt).toBeInstanceOf(Date);
        });

        it("claims an incident with no reports but a description of 120 characters", async () => {
            await createIncident({ status: "ACTIVE", description: "x".repeat(120) });
            briefIncident.mockResolvedValue({ ok: true, text: "A brief." });

            await runSummaryRound();

            expect(briefIncident).toHaveBeenCalledTimes(1);
        });

        it("skips an incident with no reports and a short description", async () => {
            await createIncident({ status: "ACTIVE", description: "x".repeat(119) });

            await runSummaryRound();

            expect(briefIncident).not.toHaveBeenCalled();
        });

        it("skips a RESOLVED incident even when it has reports", async () => {
            await createIncident({
                status: "RESOLVED",
                updates: { create: [{ message: "Water receded; road reopened." }] },
            });

            await runSummaryRound();

            expect(briefIncident).not.toHaveBeenCalled();
        });

        it("does not regenerate a brief that is already written", async () => {
            await createIncident({
                status: "ACTIVE",
                aiBrief: "An existing brief.",
                aiBriefAt: new Date(),
                updates: { create: [{ message: "A later report arrives." }] },
            });

            await runSummaryRound();

            expect(briefIncident).not.toHaveBeenCalled();
            const row = await prisma.incident.findFirst();
            expect(row.aiBrief).toBe("An existing brief.");
        });

        it("records the attempt but writes no brief when the call fails", async () => {
            await createIncident({
                status: "ACTIVE",
                updates: { create: [{ message: "Water over the roadway." }] },
            });
            briefIncident.mockResolvedValue({ ok: false, reason: "too_long" });

            await runSummaryRound();

            const row = await prisma.incident.findFirst();
            expect(row.aiBrief).toBeNull();
            expect(row.aiBriefAt).toBeInstanceOf(Date);
        });

        // With no gateway the stand-in writes no brief, so there is nothing to
        // retry and no attempt worth recording against the row.
        it("leaves aiBriefAt null when the brief is disabled", async () => {
            await createIncident({
                status: "ACTIVE",
                updates: { create: [{ message: "Water over the roadway." }] },
            });
            briefIncident.mockResolvedValue({ ok: false, reason: "disabled" });

            await runSummaryRound();

            const row = await prisma.incident.findFirst();
            expect(row.aiBrief).toBeNull();
            expect(row.aiBriefAt).toBeNull();
        });

        it("sends the reports oldest first", async () => {
            const older = new Date("2026-12-01T10:00:00Z");
            const newer = new Date("2026-12-01T11:00:00Z");
            await createIncident({
                status: "ACTIVE",
                updates: {
                    create: [
                        { message: "Second report.", createdAt: newer },
                        { message: "First report.", createdAt: older },
                    ],
                },
            });
            briefIncident.mockResolvedValue({ ok: true, text: "A brief." });

            await runSummaryRound();

            expect(briefIncident.mock.calls[0][0].updates).toEqual(["First report.", "Second report."]);
        });

        // A rejected key ends the whole round: the brief phase would only put the
        // same key in front of the same gateway.
        it("does not run the brief claim after the summary phase hits a 401", async () => {
            await prisma.incident.create({
                data: { title: "Unsummarized", severity: "LOW", latitude: 40.7, longitude: -74.0 },
            });
            await createIncident({
                status: "ACTIVE",
                updates: { create: [{ message: "Water over the roadway." }] },
            });
            summarizeIncident.mockResolvedValue({ ok: false, reason: "auth" });

            await runSummaryRound();

            expect(briefIncident).not.toHaveBeenCalled();
        });
    });

    // A throwing round (a lost database, not a rejected model call) must not
    // end the loop: without the next round there is no retry for anything.
    it("schedules the next round after one throws", async () => {
        await prisma.incident.create({
            data: { title: "Gas Leak", severity: "HIGH", latitude: 40.7, longitude: -74.0 },
        });
        summarizeIncident.mockRejectedValue(new Error("database is gone"));
        const scheduled = vi.spyOn(globalThis, "setTimeout");

        try {
            startSummaryLoop();

            await vi.waitFor(() =>
                expect(scheduled).toHaveBeenCalledWith(expect.any(Function), SUMMARY_INTERVAL_MS),
            );
        } finally {
            // the loop is endless; drop the pending round so the run can exit
            for (const call of scheduled.mock.results) clearTimeout(call.value as any);
            scheduled.mockRestore();
        }
    });

});

