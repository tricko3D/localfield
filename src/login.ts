import { createHash, randomBytes } from "node:crypto";
import { getOAuthProviderApi, oauthProvider, oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import type { GateDb } from "./db.ts";
import { GateError } from "./errors.ts";
import type { UserRecord } from "./types.ts";

const DAY = 86_400;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const OWNER_EMAIL = "owner@localfield.invalid";
const SCOPES = ["studio", "offline_access"];
const PASSWORD_ACCOUNT = "password";
const MAX_WAITING = 100;
const INVITE_DAYS = 7;
/** Better Auth offers more than this site uses. Only these paths are open. */
const OPEN_PATHS = [/^\/sign-out$/, /^\/sign-in\/social$/, /^\/callback\/github$/, /^\/error$/, /^\/oauth2\/(authorize|token|register|revoke|consent|continue)$/];
/** Exists only at the PC. The public address has no password sign-in to guess at. */
const PC_ONLY_PATHS = [/^\/sign-in\/email$/];

export interface PublicSettings {
  url: string;
  githubId: string;
  githubSecret: string;
}

/** The one part of the provider's own API used here. Its published type is too loose to use directly. */
interface TokenChecker {
  validateAccessToken(token: string): Promise<{ active?: boolean; sub?: string; scope?: string; aud?: string | string[] }>;
}

/** Someone who signed in. They can use the studio once `user` is set. */
export interface Person {
  /** "github:<number>" or "password". GitHub numbers stay the same when someone changes their name. */
  account: string;
  login: string;
  name: string;
  owner: boolean;
  user: UserRecord | null;
}

export interface JoinRequest {
  login: string;
  name: string;
  note: string;
  createdAt: number;
}

export interface Invite {
  id: string;
  note: string;
  expiresAt: number;
}

export interface Limits {
  dailyQuota: number;
  rateLimitPerHour: number;
}

export interface ConnectedApp {
  id: string;
  app: string;
  createdAt: number;
}

/** Looks up a GitHub name, so an invitation sticks to the account and not to a name someone else could take later. */
async function githubAccount(name: string): Promise<{ id: number; login: string; name: string }> {
  if (!/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(name)) throw new GateError("VALIDATION_ERROR", "That isn't a GitHub username", 400);
  const res = await fetch(`https://api.github.com/users/${name}`, { headers: { accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (res?.status === 404) throw new GateError("VALIDATION_ERROR", `GitHub has no user called ${name}`, 400);
  if (!res?.ok) throw new GateError("INTERNAL", "GitHub isn't answering right now. Try again in a minute.", 502);
  const found = (await res.json()) as { id: number; login: string; name: string | null };
  return { id: found.id, login: found.login, name: found.name || found.login };
}

/**
 * Everyone's sign-in, built on Better Auth: a password on the PC itself, GitHub on the public
 * address, and OAuth for AI apps. The address of a request never grants anything.
 */
export function createLogin(db: GateDb, opts: { port: number; ownerLogin?: string; lookup?: typeof githubAccount }) {
  const lookup = opts.lookup ?? githubAccount;
  db.raw.exec(`
    CREATE TABLE IF NOT EXISTS identities (account TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id));
    CREATE TABLE IF NOT EXISTS join_requests (account TEXT PRIMARY KEY, login TEXT NOT NULL, name TEXT NOT NULL, note TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS invites (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, note TEXT NOT NULL, expires_at INTEGER NOT NULL);
  `);
  const one = <T>(sql: string, ...args: Array<string | number>) => db.raw.prepare(sql).get(...args) as T | undefined;
  const all = <T>(sql: string, ...args: Array<string | number>) => db.raw.prepare(sql).all(...args) as T[];
  const run = (sql: string, ...args: Array<string | number>) => db.raw.prepare(sql).run(...args);

  const pcOrigin = `http://localhost:${opts.port}`;
  const settings = (): PublicSettings => ({ url: db.getSetting("public.url") ?? "", githubId: db.getSetting("github.id") ?? "", githubSecret: db.getSetting("github.secret") ?? "" });
  const secret = () => {
    if (!db.getSetting("login.secret")) db.setSetting("login.secret", randomBytes(32).toString("base64url"));
    return db.getSetting("login.secret")!;
  };

  /** The PC and the public address each get their own sign-in, over the same people and apps. */
  function build(origin: string) {
    const pc = origin === pcOrigin;
    const { githubId, githubSecret } = settings();
    return betterAuth({
      appName: "LocalField",
      database: db.raw,
      secret: secret(),
      baseURL: origin,
      emailAndPassword: { enabled: pc, disableSignUp: true, minPasswordLength: 10 },
      socialProviders: !pc ? { github: { clientId: githubId, clientSecret: githubSecret, 
          // Reads the public profile only. The email address stays with GitHub.
          disableDefaultScope: true, scope: ["read:user"], overrideUserInfoOnSignIn: true,
          mapProfileToUser: (p) => ({ login: p.login, email: `${p.id}@github.invalid` }),
        } } : {},
      user: { additionalFields: { login: { type: "string", required: false } } },
      account: { accountLinking: { enabled: false }, encryptOAuthTokens: true },
      session: { expiresIn: 30 * DAY },
      rateLimit: { enabled: true, storage: "database" },
      // Cloudflare always sets this itself. Requests on the PC have it removed.
      advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
      telemetry: { enabled: false },
      plugins: [
        oauthProvider({
          loginPage: "/sign-in",
          consentPage: "/allow",
          scopes: SCOPES,
          resources: [`${origin}/mcp`],
          enforcePerClientResources: false,
          // Tokens are looked up on every request, so disconnecting an app works at once.
          disableJwtPlugin: true,
          accessTokenExpiresIn: 8 * 3600,
          refreshTokenExpiresIn: 90 * DAY,
          // Two windows of one app may refresh at the same moment.
          refreshTokenReuseInterval: 60,
          allowDynamicClientRegistration: true,
          allowUnauthenticatedClientRegistration: true,
          clientRegistrationDefaultApplicationType: "infer",
        }),
      ],
    });
  }

  const migrate = (auth: ReturnType<typeof build>) => getMigrations(auth.options).then((m) => m.runMigrations());
  const pcLogin = build(pcOrigin);
  let publicLogin = settings().url ? build(settings().url) : null;
  const ready = migrate(pcLogin);
  const at = async (origin: string) => {
    await ready;
    return origin === pcOrigin ? pcLogin : publicLogin!;
  };
  /** Requests reach this program over plain http on a local port, whatever address the visitor used. */
  const asSeenAt = (request: Request, origin: string): Request => {
    const { pathname, search } = new URL(request.url);
    return new Request(`${origin}${pathname}${search}`, { method: request.method, headers: request.headers, body: request.body, duplex: "half" } as RequestInit);
  };

  const ownerUser = (): UserRecord => {
    const known = db.getSetting("owner.user");
    const user = (known && db.getUser(known)) || (opts.ownerLogin && db.getUserByLogin(opts.ownerLogin)) || db.createUser({ name: "Owner", login: "owner", dailyQuota: 0, rateLimitPerHour: 0 });
    if (user.id !== known) db.setSetting("owner.user", user.id);
    return user;
  };
  const userOf = (account: string): UserRecord | null => {
    const linked = one<{ user_id: string }>("SELECT user_id FROM identities WHERE account = ?", account);
    return linked ? db.getUser(linked.user_id) : null;
  };
  const personOf = (authUserId: string): Person | null => {
    const row = one<{ name: string; login: string | null; providerId: string; accountId: string }>('SELECT u.name, u.login, a."providerId", a."accountId" FROM "user" u JOIN account a ON a."userId" = u.id WHERE u.id = ? LIMIT 1', authUserId);
    if (!row) return null;
    if (row.providerId === "credential") return { account: PASSWORD_ACCOUNT, login: "", name: "Owner", owner: true, user: ownerUser() };
    const account = `github:${row.accountId}`;
    const owner = db.getSetting("owner.github") === account;
    const login = row.login ?? "";
    return { account, login, name: row.name || login, owner, user: owner ? ownerUser() : userOf(account) };
  };

  return {
    pcOrigin,
    isOwner: (userId: string) => userId === ownerUser().id,
    publicOrigin: () => settings().url,
    ready: () => ready,

    async handle(request: Request, origin: string): Promise<Response> {
      const path = new URL(request.url).pathname.replace(/^\/api\/auth/, "");
      if (![...OPEN_PATHS, ...(origin === pcOrigin ? PC_ONLY_PATHS : [])].some((p) => p.test(path))) return new Response(null, { status: 404 });
      if (path === "/oauth2/consent" && !(await this.person(request.headers, origin))?.user) throw new GateError("FORBIDDEN", "The owner has to let you in first", 403);
      return (await at(origin)).handler(asSeenAt(request, origin));
    },
    async metadata(request: Request, origin: string): Promise<Response> {
      return oauthProviderAuthServerMetadata(await at(origin))(asSeenAt(request, origin));
    },
    resource: (origin: string) => ({ resource: `${origin}/mcp`, authorization_servers: [`${origin}/api/auth`], bearer_methods_supported: ["header"], scopes_supported: SCOPES, resource_name: "LocalField" }),
    challenge: (origin: string) => `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="${SCOPES.join(" ")}"`,

    /** Who a browser belongs to, from its session cookie. */
    async person(headers: Headers, origin: string): Promise<Person | null> {
      const session = await (await at(origin)).api.getSession({ headers });
      const person = session && personOf(session.user.id);
      // The password belongs to the PC, so a session that began with it stays there too.
      return person?.account === PASSWORD_ACCOUNT && origin !== pcOrigin ? null : person;
    },
    /** Who an AI app works for, from the token it was given for this address. */
    async appPerson(authorization: string | undefined, origin: string): Promise<Person | null> {
      const token = /^Bearer\s+(\S+)$/i.exec(authorization ?? "")?.[1];
      if (!token) return null;
      const context = await (await at(origin)).$context;
      const { options } = context.getPlugin("oauth-provider") as unknown as { options: never };
      const provider = getOAuthProviderApi({ context } as never, options) as TokenChecker;
      const payload = await provider.validateAccessToken(token).catch(() => null);
      const audience = [payload?.aud ?? []].flat();
      if (!payload?.active || !payload.sub || !audience.includes(`${origin}/mcp`)) return null;
      if (!payload.scope?.split(" ").includes("studio")) return null;
      return personOf(payload.sub);
    },

    needsPassword: () => !one("SELECT 1 FROM account WHERE \"providerId\" = 'credential'"),
    async choosePassword(password: unknown): Promise<void> {
      await ready;
      if (!this.needsPassword()) throw new GateError("CONFLICT", "A password is already set", 409);
      if (typeof password !== "string" || password.length < 10) throw new GateError("VALIDATION_ERROR", "Use at least 10 characters", 400);
      const context = await pcLogin.$context;
      const user = await context.internalAdapter.createUser({ email: OWNER_EMAIL, name: "Owner", emailVerified: true }, { method: "email-password" } as never);
      await context.internalAdapter.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: await context.password.hash(password) });
    },
    /** Lets the owner choose a new password on the PC, and ends the old sessions. */
    forgetPassword(): void {
      const row = one<{ userId: string }>("SELECT \"userId\" FROM account WHERE \"providerId\" = 'credential'");
      if (!row) return;
      for (const table of ["session", "account"]) run(`DELETE FROM "${table}" WHERE "userId" = ?`, row.userId);
      run('DELETE FROM "user" WHERE id = ?', row.userId);
    },

    publicSettings: () => {
      const { url, githubId, githubSecret } = settings();
      return { url, githubId, hasSecret: Boolean(githubSecret), owner: db.getSetting("owner.githubName") ?? "" };
    },
    async savePublicSettings(input: { url: string; githubId: string; githubSecret?: string; owner: string }): Promise<void> {
      const url = URL.canParse(input.url) ? new URL(input.url) : null;
      if (!url || url.protocol !== "https:" || url.port || url.pathname !== "/" || url.search || !url.hostname.includes(".")) throw new GateError("VALIDATION_ERROR", "The public address looks like https://studio.example.com", 400);
      if (!/^[\w.-]{10,60}$/.test(input.githubId)) throw new GateError("VALIDATION_ERROR", "Copy the Client ID from the GitHub page", 400);
      if (!input.githubSecret && !settings().githubSecret) throw new GateError("VALIDATION_ERROR", "The client secret is missing", 400);
      const owner = await lookup(input.owner.trim());
      db.setSetting("owner.github", `github:${owner.id}`);
      db.setSetting("owner.githubName", owner.login);
      db.setSetting("public.url", url.origin);
      db.setSetting("github.id", input.githubId);
      if (input.githubSecret) db.setSetting("github.secret", input.githubSecret);
      publicLogin = build(url.origin);
      await this.adoptEarlierUsers();
    },
    /** People from before this login were stored by GitHub name. This ties each one to their GitHub number. */
    async adoptEarlierUsers(): Promise<void> {
      for (const user of db.listUsers()) {
        const name = /^(.+)@github$/i.exec(user.login)?.[1];
        if (!name || user.id === db.getSetting("owner.user") || one("SELECT 1 FROM identities WHERE user_id = ?", user.id)) continue;
        const found = await lookup(name).catch(() => null);
        if (found) run("INSERT OR IGNORE INTO identities VALUES (?, ?)", `github:${found.id}`, user.id);
      }
    },

    requests: () => all<JoinRequest>("SELECT login, name, note, created_at AS createdAt FROM join_requests ORDER BY created_at"),
    isWaiting: (person: Person) => Boolean(one("SELECT 1 FROM join_requests WHERE account = ?", person.account)),
    ask(person: Person, note: string): void {
      if (this.requests().length >= MAX_WAITING) throw new GateError("RATE_LIMITED", "Too many people are waiting. Ask the owner directly.", 429);
      run("INSERT OR IGNORE INTO join_requests VALUES (?, ?, ?, ?, ?)", person.account, person.login, person.name.slice(0, 80), note.slice(0, 300), Date.now());
    },
    answer(login: string, allow: boolean, limits: Limits): void {
      const request = one<{ account: string; login: string; name: string }>("SELECT * FROM join_requests WHERE login = ?", login);
      if (!request) throw new GateError("VALIDATION_ERROR", "That request is no longer waiting", 404);
      if (allow && !userOf(request.account)) this.admit(request.account, request.login, request.name, limits);
      run("DELETE FROM join_requests WHERE account = ?", request.account);
    },
    admit(account: string, login: string, name: string, limits: Limits): UserRecord {
      const user = db.createUser({ name, login: `${login}@github`, ...limits });
      run("INSERT INTO identities VALUES (?, ?)", account, user.id);
      return user;
    },
    invites: () => all<Invite>("SELECT id, note, expires_at AS expiresAt FROM invites WHERE expires_at > ? ORDER BY expires_at DESC", Date.now()),
    /** A link that lets one person in. Only its hash is kept, so it can be shown once. */
    invite(note: string): { invite: Invite; link: string } {
      const { url } = settings();
      if (!url) throw new GateError("CONFLICT", "Set up the public address first, so people can reach this PC", 409);
      const token = randomBytes(24).toString("base64url");
      const invite = { id: randomBytes(8).toString("hex"), note: note.slice(0, 80), expiresAt: Date.now() + INVITE_DAYS * DAY * 1000 };
      run("DELETE FROM invites WHERE expires_at < ?", Date.now());
      run("INSERT INTO invites VALUES (?, ?, ?, ?)", invite.id, hash(token), invite.note, invite.expiresAt);
      return { invite, link: `${url}/invite/${token}` };
    },
    cancelInvite: (id: string) => void run("DELETE FROM invites WHERE id = ?", id),
    checkInvite: (token: string) => Boolean(one("SELECT 1 FROM invites WHERE token_hash = ? AND expires_at > ?", hash(token), Date.now())),
    acceptInvite(token: string, person: Person, limits: Limits): void {
      if (person.user) return; // someone who is already in doesn't use the link up
      const used = run("DELETE FROM invites WHERE token_hash = ? AND expires_at > ?", hash(token), Date.now());
      if (!used.changes) throw new GateError("UNAUTHORIZED", "This invite was already used, cancelled or has expired. Ask for a new one.", 401);
      run("DELETE FROM join_requests WHERE account = ?", person.account);
      this.admit(person.account, person.login, person.name, limits);
    },

    apps(userId: string): ConnectedApp[] {
      const people = this.authUsers(userId);
      return people.flatMap((id) => all<{ id: string; app: string | null; createdAt: string }>('SELECT c.id, k.name AS app, c."createdAt" FROM "oauthConsent" c LEFT JOIN "oauthClient" k ON k."clientId" = c."clientId" WHERE c."userId" = ? ORDER BY c."createdAt" DESC', id)).map((a) => ({ id: a.id, app: a.app || "An AI app", createdAt: new Date(a.createdAt).getTime() }));
    },
    disconnect(id: string, userId?: string): void {
      const consent = one<{ userId: string; clientId: string }>('SELECT "userId", "clientId" FROM "oauthConsent" WHERE id = ?', id);
      if (!consent || (userId && !this.authUsers(userId).includes(consent.userId))) return;
      for (const table of ["oauthAccessToken", "oauthRefreshToken", "oauthConsent"]) run(`DELETE FROM "${table}" WHERE "userId" = ? AND "clientId" = ?`, consent.userId, consent.clientId);
    },
    appName: (clientId: string) => one<{ name: string | null }>('SELECT name FROM "oauthClient" WHERE "clientId" = ?', clientId),
    /** The owner can have two sign-ins, the password and GitHub, that lead to the same person. */
    authUsers(userId: string): string[] {
      const accounts = all<{ account: string }>("SELECT account FROM identities WHERE user_id = ?", userId).map((r) => r.account);
      if (userId === db.getSetting("owner.user")) accounts.push(PASSWORD_ACCOUNT, db.getSetting("owner.github") ?? "");
      return all<{ userId: string; providerId: string; accountId: string }>('SELECT "userId", "providerId", "accountId" FROM account').filter((a) => accounts.includes(a.providerId === "credential" ? PASSWORD_ACCOUNT : `github:${a.accountId}`)).map((a) => a.userId);
    },
  };
}

export type Login = ReturnType<typeof createLogin>;
