// Email seam: docs/adr/0020-sos-email-provider.md
//
// Off (both variables unset) is the local default: the dispatch round sends
// nothing and its logs stay PENDING. Both set and valid turns it on.
// Anything in between is a configuration error that /api/health reports.
import nodemailer from "nodemailer";

const SMTP_URL_ENV = "SMTP_URL";
const FROM_ENV = "EMAIL_FROM";

const SEND_TIMEOUT_MS = 10_000;

type Config = { host: string; port: number; secure: boolean; auth?: { user: string; pass: string}; from: string};

function env(name: string): string | undefined {
    const value = process.env[name]?.trim();
    return value ? value: undefined;
} // trim, treat "" as unset

function readConfig(): Config | null { // private, not exported
    const url = env(SMTP_URL_ENV); // process.env["SMTP_URL"], trimmed "" -> undefined
    const from = env(FROM_ENV); // process.env["EMAIL_FROM"], same
    if(!url && !from) return null; // both absent: email is off
    if (!url || !from) {
        throw new Error(`Set both ${SMTP_URL_ENV} and ${FROM_ENV}, or neither`);
    }

    // 1. Parse. A bad URL is a configuration error, not an "off" state.
    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        throw new Error(`${SMTP_URL_ENV} is not a URL. Expected smtps://user:password@host:465`);
    }

    // 2. Validate. Only SMTP, and a host to connect to.
    const secure = parsed.protocol === "smtps:";
    if (!secure && parsed.protocol !== "smtp:") {
        throw new Error(`${SMTP_URL_ENV} must use smtp: or smtps:, not ${parsed.protocol}`);
    }
    if (!parsed.hostname) throw new Error(`${SMTP_URL_ENV} has no host.`);
    const port = parsed.port ? Number(parsed.port) : secure ? 465 : 587;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error(`${SMTP_URL_ENV} has an invalid port.`);
    }
    // An address, or display name around one: "SafeWatch <alerts@example.com>".
    if (!/^[^<>]*<?[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>?$/.test(from)) {
        throw new Error(`${FROM_ENV} is not an email address.`);
    }

    // 3. Build. The credentials are percent-decoded: a password with an @ or a 
    // / in it has to be encoded in a URL, and nodemailer wants the real bytes.
    return {
        host: parsed.hostname,
        port,
        secure,
        auth: parsed.username
          ? { user: decodeURIComponent(parsed.username), pass: decodeURIComponent(parsed.password) }
          : undefined,
        from,
    };
}


export type EmailHealth = | { source: "off"; status: "ok" }
| { source: "smtp"; status: "configured" | "error"};

export type EmailMessage = { to: string; subject: string; text: string };
export type EmailResult = { ok: true } | { ok: false; reason: string };

export function emailEnabled(): boolean {
    try {
        return readConfig() !== null;
    } catch {
        return false;
    }
}
export function emailHealth(): EmailHealth {
    try {
        return readConfig() ? { source: "smtp", status: "configured" }: { source: "off", status: "ok" };
    } catch {
        return { source: "smtp", status: "error" };
    }
}
// Sends one message. Never throws: every outcome is an EmailResult. The reason
// carries the server's code, never the error's stack or the SMTP credentials.

export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
    let config: Config | null;
    try {
        config = readConfig();
    } catch {
        config = null;
    }
    if (!config) return { ok: false, reason: "Email is not configured."};

    const transport = nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure,
        auth: config.auth,
        connectionTimeout: SEND_TIMEOUT_MS,
        greetingTimeout: SEND_TIMEOUT_MS,
        socketTimeout: SEND_TIMEOUT_MS,
    });

    try {
        const info = await transport.sendMail({
            from: config.from,
            to: message.to,
            subject: message.subject,
            text: message.text,
        });
        // A server can accept the connection and still refuse the recipient
        if (info.accepted.length === 0) return { ok: false, reason: "The server accepted no recipient." };
        return { ok:true };
      } catch (err) {
        return { ok: false, reason: failureReason(err) };
      } finally {
        // One transport per send: a round sends at most four and the worker exits
        // between executions, so a pooled connection would be held for nothing.
        transport.close();
    }
}

// SMTP errors carry a server reply code, a socket code, or neither.
function failureReason(err: unknown): string {
    const e = err as { responseCode?: unknown; code?: unknown};
    if (typeof e.responseCode === "number") return `SMTP server answered ${e.responseCode}.`;
    if (typeof e.code === "string") return `SMTP connection failed: ${e.code}.`;
    return "Email could not be sent.";
}
