import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Route, Switch, useLocation, useParams } from "wouter";
import {
  getGetIncidentQueryKey,
  getListContactsQueryKey,
  getListIncidentsQueryKey,
  getSearchAddressesQueryKey,
  useCreateContact,
  useDeleteContact,
  useGetIncident,
  useListContacts,
  useListIncidents,
  useRegisterUser,
  useSearchAddresses,
  useUpdateContact,
  useUpdateLocation,
  useUpdateUserProfile,
  type EmergencyContact,
  type Incident,
} from "@workspace/api-client-react";
import { AlertTriangle, Bell, Check, ChevronRight, CircleAlert, Clock3, ContactRound, House, MapPin, MapPinned, Moon, Pencil, Plus, RefreshCw, Shield, Siren, Sun, X } from "lucide-react";
import { HomeDashboard } from "./components/HomeDashboard";

type SessionUser = { id?: string; name?: string | null; phoneNumber?: string | null; image?: string | null };
type Session = { user?: SessionUser | null } | null;

function useTheme() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const stored = window.localStorage.getItem("safewatch-theme");
    if (stored === "dark") return true;
    if (stored === "light") return false;
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  });

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
    window.localStorage.setItem("safewatch-theme", isDark ? "dark" : "light");
  }, [isDark]);

  const toggle = useCallback(() => setIsDark((prev) => !prev), []);
  return { isDark, toggle };
}

function returnToSignInOnUnauthorized(error: unknown) {
  const status = (error as { status?: number; response?: { status?: number } })?.status ??
    (error as { response?: { status?: number } })?.response?.status;
  if (status === 401 && window.location.pathname !== "/") window.location.assign("/");
}
const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: returnToSignInOnUnauthorized }),
  mutationCache: new MutationCache({ onError: returnToSignInOnUnauthorized }),
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

const incidentKey = (params?: { category?: string }) => getListIncidentsQueryKey(params);
const categories = ["ALL", "FIRE", "CRIME", "WEATHER", "TRAFFIC", "MEDICAL", "OTHER"];
const severityTone: Record<string, string> = {
  LOW: "severity-low", MEDIUM: "severity-medium", HIGH: "severity-high", CRITICAL: "severity-critical",
};

function LoadingCard({ label = "Loading…" }: { label?: string }) {
  return <div className="glass-card loading-card" aria-busy="true" data-testid="status-loading">
    <span className="sr-only">{label}</span><div className="skeleton skeleton-title" /><div className="skeleton" /><div className="skeleton skeleton-short" />
  </div>;
}
function ErrorCard({ retry, message = "We couldn't load this right now." }: { retry: () => void; message?: string }) {
  return <div role="alert" className="empty-card error-card" data-testid="status-error">
    <CircleAlert size={24} /><p>{message}</p><button className="button button-secondary" onClick={retry} data-testid="button-retry">Try again</button>
  </div>;
}
function Shell({
  children,
  user,
  onSignOut,
  isDark,
  onToggleTheme,
}: {
  children: ReactNode;
  user: SessionUser | null;
  onSignOut: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}) {
  const [path] = useLocation();
  const isHomeDashboard = Boolean(user) && path === "/";
  const nav = [
    { href: "/", text: "Home", icon: House }, { href: "/incident_feed", text: "Feed", icon: MapPinned },
    { href: "/alerts", text: "Alerts", icon: Bell }, { href: "/contacts", text: "Contacts", icon: ContactRound },
  ];
  return <div className={`app-shell ${isHomeDashboard ? "app-shell-wide" : ""}`}>
    {user && <header className={`topline ${isHomeDashboard ? "topline-wide" : ""}`}>
      <Link href="/" className="brand-lockup" data-testid="link-brand"><span className="brand-mark"><Shield size={18} /></span><span>SafeWatch</span></Link>
      <div className="user-actions">
        <button
          type="button"
          className="theme-toggle"
          onClick={onToggleTheme}
          aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
          aria-pressed={isDark}
          data-testid="button-toggle-theme"
        >
          {isDark ? <Sun size={15} /> : <Moon size={15} />}
          <span>{isDark ? "Light" : "Dark"}</span>
        </button>
        <span className="user-name">{user.name || "Your safety dashboard"}</span>
        <button className="signout" onClick={onSignOut} data-testid="button-signout">Sign out</button>
      </div>
    </header>}
    <div className={user ? (isHomeDashboard ? "page-frame page-frame-dashboard" : "page-frame") : "page-frame auth-frame"}>{children}</div>
    {user && <nav className="bottom-nav" aria-label="Primary">
      {nav.slice(0, 2).map((item) => <Link key={item.href} href={item.href} aria-current={path === item.href ? "page" : undefined} className={`nav-item ${path === item.href || (item.href !== "/" && path.startsWith(item.href)) ? "active" : ""}`} data-testid={`link-nav-${item.text.toLowerCase()}`}>
        <item.icon size={21} strokeWidth={2.1} /><span>{item.text}</span>
      </Link>)}
      <SosButton />
      {nav.slice(2).map((item) => <Link key={item.href} href={item.href} aria-current={path === item.href ? "page" : undefined} className={`nav-item ${path === item.href ? "active" : ""}`} data-testid={`link-nav-${item.text.toLowerCase()}`}>
        <item.icon size={21} strokeWidth={2.1} /><span>{item.text}</span>
      </Link>)}
    </nav>}
  </div>;
}

async function postAuthAction(actionPath: string) {
  const csrfRes = await fetch("/api/auth/csrf", { credentials: "include" });
  const { csrfToken } = (await csrfRes.json()) as { csrfToken?: string };
  const form = document.createElement("form");
  form.method = "POST";
  form.action = actionPath;
  const csrfInput = document.createElement("input");
  csrfInput.type = "hidden";
  csrfInput.name = "csrfToken";
  csrfInput.value = csrfToken ?? "";
  form.appendChild(csrfInput);
  const callbackInput = document.createElement("input");
  callbackInput.type = "hidden";
  callbackInput.name = "callbackUrl";
  callbackInput.value = "/";
  form.appendChild(callbackInput);
  document.body.appendChild(form);
  form.submit();
}

function SignIn({ isDark, onToggleTheme }: { isDark: boolean; onToggleTheme: () => void }) {
  const params = new URLSearchParams(window.location.search);
  const error = params.get("error");
  const [submitting, setSubmitting] = useState(false);
  function handleSignIn() {
    setSubmitting(true);
    void postAuthAction("/api/auth/signin/github").catch(() => {
      setSubmitting(false);
      window.location.assign("/?error=OAuthSignin");
    });
  }
  return <main className="signin-wrap">
    <div className="signin-top-row">
      <div className="signin-emblem"><Shield size={27} /></div>
      <button
        type="button"
        className="theme-toggle"
        onClick={onToggleTheme}
        aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
        aria-pressed={isDark}
        data-testid="button-toggle-theme"
      >
        {isDark ? <Sun size={15} /> : <Moon size={15} />}
        <span>{isDark ? "Light" : "Dark"}</span>
      </button>
    </div>
    <p className="eyebrow">SAFETY STARTS HERE</p>
    <h1>Safety starts with<br /><span>staying connected.</span></h1>
    <p className="signin-copy">Sign in with GitHub to continue to your safety dashboard.</p>
    {error && <p className="notice" role="alert" data-testid="status-auth-error">We couldn't sign you in. Please try again.</p>}
    <button type="button" className="button button-primary signin-button" onClick={handleSignIn} disabled={submitting} data-testid="link-signin-github">{submitting ? "Redirecting…" : "Continue with GitHub"} <ChevronRight size={18} /></button>
    <p className="signin-foot"><Shield size={14} /> Your safety information stays private.</p>
  </main>;
}

function useAuthRedirect(error: unknown) {
  useEffect(() => {
    const status = (error as { status?: number; response?: { status?: number } } | null)?.status ??
      (error as { response?: { status?: number } } | null)?.response?.status;
    if (status === 401 && window.location.pathname !== "/") window.location.assign("/");
  }, [error]);
}

function IncidentRows({ incidents }: { incidents: Incident[] }) {
  return <div className="incident-list">
    {incidents.map((incident) => <Link key={incident.id} href={`/incident_feed/${incident.id}`} className="incident-row" data-testid={`card-incident-${incident.id}`}>
      <div className="category-disc"><AlertTriangle size={20} /></div><div className="incident-row-body"><div className="incident-meta"><span><i /> Live · {categoryLabel(incident.category)}</span><b className={severityTone[incident.severity.toUpperCase()] ?? "severity-low"}>{incident.severity}</b></div><h3>{incident.title}</h3><p>{incident.address || "Location unavailable"}</p><small><Clock3 size={13} /> {timeAgo(incident.createdAt)}</small></div><ChevronRight className="row-chevron" size={18} /></Link>)}
  </div>;
}

function categoryLabel(category: string) {
  return category.toLowerCase().replaceAll("_", " ").replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
function timeAgo(value?: string) {
  if (!value) return "Recently";
  const mins = Math.max(1, Math.round((Date.now() - new Date(value).getTime()) / 60000));
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}
function EmptyState({ icon, title, body }: { icon: ReactNode; title: string; body: string }) {
  return <div className="empty-card" data-testid="empty-state"><div className="empty-icon">{icon}</div><strong>{title}</strong><p>{body}</p></div>;
}
function SosButton() {
  const [open, setOpen] = useState(false);
  return <div className="sos-dock">
    <button className="sos-dock-button" aria-label="Emergency support" onClick={() => setOpen(!open)} data-testid="button-sos-dock"><Siren size={21} /></button>
    {open && <div className="sos-popover"><strong>Emergency support</strong><p>For immediate danger, call your local emergency number.</p><button onClick={() => setOpen(false)} className="text-action">Close</button></div>}
  </div>;
}

function IncidentFeedPage() {
  const category = new URLSearchParams(window.location.search).get("category") ?? undefined;
  const params = category ? { category } : undefined;
  const incidents = useListIncidents(params, { query: { queryKey: incidentKey(params) } });
  useAuthRedirect(incidents.error);
  const count = incidents.data?.length ?? 0;
  return <main className="feed-page">
    <header className="feed-header"><div><h1><span>Incident</span> Feed</h1><p>Here's everything that's happened near your current location.</p><div className="address-chip"><MapPin size={14} /><strong>350 5th Ave</strong><span>· 1 mi</span><button onClick={() => window.location.assign("/")} data-testid="button-change-location">Change</button></div></div>
      <button className="icon-button" aria-label="Refresh feed" onClick={() => void incidents.refetch()} disabled={incidents.isFetching} data-testid="button-refresh-feed"><RefreshCw size={18} className={incidents.isFetching ? "spin" : ""} /></button>
    </header>
    <div className="category-filter" aria-label="Filter incidents by category">{categories.map((item) => <Link key={item} href={item === "ALL" ? "/incident_feed" : `/incident_feed?category=${item}`} aria-current={(category ?? "ALL") === item ? "true" : undefined} className={`category-chip ${(category ?? "ALL") === item ? "selected" : ""}`} data-testid={`filter-category-${item.toLowerCase()}`}>{item === "ALL" ? "All" : categoryLabel(item)}</Link>)}</div>
    <div className="feed-count">{count} incident{count === 1 ? "" : "s"} <span>· Newest first</span><Link href="/incident_feed" data-testid="link-clear-filter">Clear</Link></div>
    {incidents.isLoading ? <><LoadingCard /><LoadingCard /></> : incidents.isError ? <ErrorCard retry={() => { void incidents.refetch(); }} /> : count ? <IncidentRows incidents={incidents.data ?? []} /> : <EmptyState icon={<Shield size={24} />} title={category ? `No ${categoryLabel(category)} incidents right now.` : "No active incidents right now."} body="Check the feed again later for updates in your area." />}
  </main>;
}

function IncidentDetailPage() {
  const { id = "" } = useParams<{ id: string }>();
  const detail = useGetIncident(id, { query: { enabled: Boolean(id), queryKey: getGetIncidentQueryKey(id) } });
  useAuthRedirect(detail.error);
  const incident = detail.data;
  if (detail.isLoading) return <main className="detail-page"><LoadingCard label="Loading incident details" /></main>;
  if (detail.isError || !incident) return <main className="detail-page"><ErrorCard retry={() => { void detail.refetch(); }} message="This incident could not be found." /></main>;
  return <main className="detail-page"><div className="detail-panel">
    <Link href="/incident_feed" className="back-link" data-testid="link-back-feed">← Back to feed</Link>
    <header className="detail-header"><p className="eyebrow">{categoryLabel(incident.category)}</p><h1>{incident.title}</h1><div className="detail-tags"><span className={`severity-tag ${severityTone[incident.severity.toUpperCase()] ?? "severity-low"}`}>{incident.severity}</span><span className="status-tag">{incident.status}</span></div><p className="detail-address"><MapPin size={15} />{incident.address || "Location unavailable"}</p><p className="detail-time">Reported {timeAgo(incident.createdAt)}</p></header>
    {incident.description && <section className="detail-section"><h2>Details</h2><p>{incident.description}</p></section>}
    <section className="detail-section"><h2>Timeline</h2>{incident.updates?.length ? <ol className="timeline">{incident.updates.map((item, i) => <li key={i}><span className="timeline-dot" /><p>{String(item.message ?? item.status ?? "Incident update")}</p>{typeof item.createdAt === "string" && <small>{timeAgo(item.createdAt)}</small>}</li>)}</ol> : <p className="muted-text">No updates yet.</p>}</section>
  </div></main>;
}

function ContactsPage() {
  const qc = useQueryClient();
  const contacts = useListContacts({ query: { queryKey: getListContactsQueryKey() } });
  const create = useCreateContact({ mutation: { onSuccess: () => qc.invalidateQueries({ queryKey: getListContactsQueryKey() }) } });
  const update = useUpdateContact({ mutation: { onSuccess: () => qc.invalidateQueries({ queryKey: getListContactsQueryKey() }) } });
  const remove = useDeleteContact({ mutation: { onSuccess: () => qc.invalidateQueries({ queryKey: getListContactsQueryKey() }) } });
  const [tab, setTab] = useState<"list" | "add">("list");
  const [edit, setEdit] = useState<EmergencyContact | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  useAuthRedirect(contacts.error);
  const busy = create.isPending || update.isPending || remove.isPending;
  function saveContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(event.currentTarget);
    const values = { name: `${String(data.get("firstName")).trim()} ${String(data.get("lastName")).trim()}`.trim(), phoneNumber: String(data.get("phoneNumber")).trim(), relationship: String(data.get("relationship") || "") || null, isPrimary: data.get("isPrimary") === "on" };
    if (edit) update.mutate({ id: edit.id, data: values }, { onSuccess: () => { setEdit(null); setTab("list"); } });
    else create.mutate({ data: values }, { onSuccess: () => { form.reset(); setTab("list"); } });
  }
  return <main className="contacts-page">
    {edit && <div className="modal-scrim" role="presentation" onClick={() => setEdit(null)}><section className="contact-modal" role="dialog" aria-modal="true" aria-labelledby="edit-contact-title" onClick={(e) => e.stopPropagation()}><button className="modal-close" onClick={() => setEdit(null)} aria-label="Close" data-testid="button-close-edit"><X size={20} /></button><h2 id="edit-contact-title"><span>Edit</span> Contact</h2><ContactEditor key={edit.id} initial={edit} onSubmit={saveContact} busy={busy} onDelete={() => setConfirmId(edit.id)} onCancel={() => setEdit(null)} />{confirmId === edit.id && <div className="confirm-delete" role="group"><p>Remove {edit.name} from your contacts? They will stop being notified when you press SOS.</p><div><button className="button button-secondary" onClick={() => setConfirmId(null)} data-testid="button-keep-contact">Keep</button><button className="button button-muted" disabled={busy} onClick={() => remove.mutate({ id: edit.id }, { onSuccess: () => { setConfirmId(null); setEdit(null); } })} data-testid="button-confirm-delete">{remove.isPending ? "Removing…" : "Remove contact"}</button></div></div>}</section></div>}
    <div className="contacts-panel">
      <header className="contacts-header"><div><p className="eyebrow">YOUR SAFETY CIRCLE</p><h1><span>{tab === "add" ? "Add" : "Emergency"}</span><br />{tab === "add" ? "Contact" : "Contacts"}</h1><p>People who can help when it matters.</p></div>{tab === "list" && <button className="text-action" onClick={() => setTab("add")} data-testid="button-add-contact"><Plus size={17} /> Add</button>}</header>
      <div className="segmented">
        <button aria-pressed={tab === "add"} className={tab === "add" ? "selected" : ""} onClick={() => { setTab("add"); setEdit(null); }} data-testid="tab-add-contact">Add Contact</button>
        <button aria-pressed={tab === "list"} className={tab === "list" ? "selected" : ""} onClick={() => { setTab("list"); setEdit(null); }} data-testid="tab-contact-list">Contacts</button>
      </div>
      {tab === "add" ? <ContactEditor onSubmit={saveContact} busy={busy} onCancel={() => setTab("list")} /> : contacts.isLoading ? <LoadingCard label="Loading contacts" /> : contacts.isError ? <ErrorCard retry={() => { void contacts.refetch(); }} /> : contacts.data?.length ? <div className="contacts-list">{contacts.data.map((contact) => <article key={contact.id} className="contact-row" data-testid={`card-contact-${contact.id}`}><div className="contact-avatar">{contact.name.split(/\s+/).map((s) => s[0]).slice(0, 2).join("").toUpperCase()}</div><div className="contact-copy"><strong>{contact.name}</strong><span>{contact.relationship ? categoryLabel(contact.relationship) : "Emergency contact"} · {contact.phoneNumber}</span>{contact.isPrimary && <em>Primary contact</em>}</div><button className="contact-edit" aria-label={`Edit ${contact.name}`} onClick={() => setEdit(contact)} data-testid={`button-edit-contact-${contact.id}`}><Pencil size={17} /></button></article>)}</div> : <EmptyState icon={<ContactRound size={24} />} title="No contacts yet" body="Add someone you trust to your safety circle." />}
      {(create.isError || update.isError || remove.isError) && <p className="form-error" role="alert">Couldn't save that change. Check your connection and try again.</p>}
    </div>
  </main>;
}

function ContactEditor({ initial, onSubmit, busy, onCancel, onDelete }: { initial?: EmergencyContact; onSubmit: (event: FormEvent<HTMLFormElement>) => void; busy: boolean; onCancel?: () => void; onDelete?: () => void }) {
  return <form className="contact-form" onSubmit={onSubmit}>
    <Field label="First Name" id="contact-first"><input className="field" id="contact-first" name="firstName" required defaultValue={initial?.name.split(/\s+/)[0] ?? ""} placeholder="Alex" data-testid="input-contact-first-name" /></Field>
    <Field label="Last Name" id="contact-last"><input className="field" id="contact-last" name="lastName" required defaultValue={initial?.name.split(/\s+/).slice(1).join(" ") ?? ""} placeholder="Chalif" data-testid="input-contact-last-name" /></Field>
    <Field label="Phone Number" id="contact-phone"><input className="field" id="contact-phone" name="phoneNumber" required type="tel" defaultValue={initial?.phoneNumber ?? ""} placeholder="561-309-3489" data-testid="input-contact-phone" /></Field>
    <div className="form-columns"><Field label="Relationship" id="contact-relationship"><select className="field" id="contact-relationship" name="relationship" defaultValue={initial?.relationship ?? ""} data-testid="select-contact-relationship"><option value="">Select</option><option value="PARENT">Parent</option><option value="SPOUSE">Spouse</option><option value="SIBLING">Sibling</option><option value="FRIEND">Friend</option><option value="OTHER">Other</option></select></Field><label className="primary-toggle"><span>Primary Contact?</span><span><input name="isPrimary" type="checkbox" defaultChecked={initial?.isPrimary ?? false} data-testid="input-contact-primary" /> {initial?.isPrimary ? "Yes" : "No"}</span></label></div>
    <button className="button button-primary save-contact" type="submit" disabled={busy} data-testid="button-save-contact">{busy ? "Saving…" : "Save Contact"}</button>
    {initial && <button type="button" className="button button-outline remove-contact" onClick={onDelete} disabled={busy} data-testid="button-remove-contact">Remove this contact</button>}
    {onCancel && initial && <button type="button" className="button button-outline" onClick={onCancel}>Cancel</button>}
  </form>;
}
function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return <div className="form-field"><label htmlFor={id}>{label} <span>*</span></label>{children}</div>;
}

function AlertsPage() {
  const [windowId, setWindowId] = useState<"day" | "week">("day");
  return <main className="alerts-panel">
    <header><p className="eyebrow">STAY IN THE KNOW</p><h1><span>Alerts</span><br />Feed</h1><p>Catch up on anything you missed while you were away.</p></header>
    <div className="segmented"><button onClick={() => setWindowId("day")} aria-pressed={windowId === "day"} className={windowId === "day" ? "selected" : ""} data-testid="tab-alerts-day">24 hours</button><button onClick={() => setWindowId("week")} aria-pressed={windowId === "week"} className={windowId === "week" ? "selected" : ""} data-testid="tab-alerts-week">7 days</button></div>
    <EmptyState icon={<Bell size={24} />} title={windowId === "day" ? "No alerts in the last 24 hours." : "No alerts in the last 7 days."} body="New safety alerts for your area will appear here." />
  </main>;
}

function LocationAddressField({ onChoose }: { onChoose: (point: { latitude: number; longitude: number }) => void }) {
  const [q, setQ] = useState("");
  const params = { q };
  const matches = useSearchAddresses(params, { query: { enabled: q.trim().length >= 3, queryKey: getSearchAddressesQueryKey(params) } });
  const values = useMemo(() => {
    const raw = matches.data as { results?: unknown[]; addresses?: unknown[]; features?: unknown[] } | unknown[] | undefined;
    if (Array.isArray(raw)) return raw;
    return raw?.results ?? raw?.addresses ?? raw?.features ?? [];
  }, [matches.data]);
  return <div className="address-search"><input className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search an address" data-testid="input-location-search" />{matches.isLoading && <small>Looking up that address…</small>}{matches.isError && <small className="form-error">Couldn't search addresses.</small>}{values.length > 0 && <ul>{values.slice(0, 4).map((item, index) => {
    const entry = typeof item === "object" && item !== null ? item as { label?: string; address?: string; latitude?: number | string; longitude?: number | string; lat?: number | string; lon?: number | string; coordinates?: { latitude?: number; longitude?: number } } : {};
    const latitude = Number(entry.latitude ?? entry.lat ?? entry.coordinates?.latitude);
    const longitude = Number(entry.longitude ?? entry.lon ?? entry.coordinates?.longitude);
    const label = typeof item === "string" ? item : String(entry.label ?? entry.address ?? "Address result");
    return <li key={index}><button type="button" disabled={!Number.isFinite(latitude) || !Number.isFinite(longitude)} onClick={() => { onChoose({ latitude, longitude }); setQ(label); }} data-testid={`button-address-result-${index}`}>{label}</button></li>;
  })}</ul>}</div>;
}

function SignupPage({ user }: { user: SessionUser | null }) {
  const [qc] = useState(() => queryClient);
  const register = useRegisterUser();
  const update = useUpdateUserProfile();
  const locationMutation = useUpdateLocation();
  const [saved, setSaved] = useState(false);
  const pending = register.isPending || update.isPending;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const payload = { name: String(data.get("name")).trim(), phoneNumber: String(data.get("phoneNumber")).trim() };
    const mutation = user ? update : register;
    mutation.mutate({ data: payload }, { onSuccess: () => { setSaved(true); void qc.invalidateQueries({ queryKey: getListContactsQueryKey() }); } });
  }
  if (saved) return <main className="signup-panel"><div className="success-mark"><Check size={25} /></div><p className="eyebrow">PROFILE COMPLETE</p><h1>You're all set.</h1><p>Your safety profile is ready to go.</p><Link className="button button-primary" href="/" data-testid="link-profile-home">Continue to SafeWatch</Link></main>;
  return <main className="signup-panel"><Link href="/" className="back-link" data-testid="link-signup-back">← Back</Link><p className="eyebrow">A FEW DETAILS</p><h1>Complete your<br /><span>profile.</span></h1><p className="signup-copy">Help your emergency contacts recognize you and reach you quickly.</p><form className="contact-form" onSubmit={submit}><Field label="Full Name" id="profile-name"><input id="profile-name" name="name" className="field" required defaultValue={user?.name ?? ""} placeholder="Your name" data-testid="input-profile-name" /></Field><Field label="Phone Number" id="profile-phone"><input id="profile-phone" name="phoneNumber" className="field" required type="tel" defaultValue={user?.phoneNumber ?? ""} placeholder="Your phone number" data-testid="input-profile-phone" /></Field><LocationAddressField onChoose={(point) => locationMutation.mutate({ data: point })} />{locationMutation.isSuccess && <small className="location-saved">Location saved.</small>}{locationMutation.isError && <small className="form-error">Couldn't save your location.</small>}<button className="button button-primary save-contact" disabled={pending} data-testid="button-save-profile">{pending ? "Saving…" : "Save profile"}</button>{(register.isError || update.isError) && <p className="form-error" role="alert">Couldn't save your profile. Please try again.</p>}</form></main>;
}

function AuthenticatedRoutes({
  user,
  onSignOut,
  isDark,
  onToggleTheme,
}: {
  user: SessionUser | null;
  onSignOut: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}) {
  if (!user) return <SignIn isDark={isDark} onToggleTheme={onToggleTheme} />;
  return <Shell user={user} onSignOut={onSignOut} isDark={isDark} onToggleTheme={onToggleTheme}><Switch>
    <Route path="/" component={() => (
      <HomeDashboard
        user={user}
        isDark={isDark}
        categoryLabel={categoryLabel}
        timeAgo={timeAgo}
        onAuthError={returnToSignInOnUnauthorized}
      />
    )} />
    <Route path="/alerts" component={AlertsPage} />
    <Route path="/contacts" component={ContactsPage} />
    <Route path="/incident_feed" component={IncidentFeedPage} />
    <Route path="/incident_feed/:id" component={IncidentDetailPage} />
    <Route path="/signup" component={() => <SignupPage user={user} />} />
    <Route component={() => <main className="not-found"><h1>Page not found</h1><Link href="/" className="text-action">Return home</Link></main>} />
  </Switch></Shell>;
}

function AppContent() {
  const { isDark, toggle } = useTheme();
  const session = useQuery<Session>({
    queryKey: ["/api/auth/session"],
    queryFn: async () => {
      const response = await fetch("/api/auth/session", { credentials: "include" });
      if (response.status === 401) return null;
      if (!response.ok) throw Object.assign(new Error("Session unavailable"), { status: response.status });
      return response.json() as Promise<Session>;
    },
    retry: false,
  });
  const [location, setLocation] = useLocation();
  useEffect(() => {
    if (session.data?.user && !session.data.user.phoneNumber && window.location.pathname === "/") setLocation("/signup");
    if (session.isFetched && !session.data?.user && location !== "/") setLocation("/");
  }, [session.data, session.isFetched, location, setLocation]);
  function signOut() {
    void postAuthAction("/api/auth/signout").catch(() => window.location.assign("/"));
  }
  if (session.isLoading) return <div className="session-loading"><div className="loading-logo"><Shield size={23} /></div><LoadingCard label="Checking your session" /></div>;
  if (session.isError) return <div className="session-loading"><ErrorCard retry={() => { void session.refetch(); }} message="SafeWatch couldn't connect. Check your connection and try again." /></div>;
  return <AuthenticatedRoutes user={session.data?.user ?? null} onSignOut={signOut} isDark={isDark} onToggleTheme={toggle} />;
}

function App() {
  return <QueryClientProvider client={queryClient}><AppContent /></QueryClientProvider>;
}

export default App;
