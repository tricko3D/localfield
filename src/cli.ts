import { loadEnvConfig } from "./config.ts";
import { openDatabase } from "./db.ts";
import { createLogin } from "./login.ts";

function arg(name: string, fallback = ""): string {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx === -1) return fallback;
  return process.argv[idx + 1] ?? fallback;
}

function usage() {
  console.log(`LocalField admin CLI. People join from the dashboard, this is for everything else.

  npm run admin -- password forget       Choose a new dashboard password at http://localhost
  npm run admin -- user list
  npm run admin -- user block --id USER_ID
  npm run admin -- user unblock --id USER_ID
  npm run admin -- key issue --user USER_ID_OR_LOGIN [--label NAME]
    A key only works for scripts on this PC. AI apps sign in without one.
  npm run admin -- key revoke --id KEY_ID
  npm run admin -- key list [--user USER_ID]
  npm run admin -- job list [--user USER_ID]
`);
}

const env = loadEnvConfig();
const db = openDatabase(env.databasePath);
const [cmd, sub] = process.argv.slice(2);

try {
  if (cmd === "password" && sub === "forget") {
    const login = createLogin(db, { port: env.port });
    await login.ready();
    login.forgetPassword();
    console.log(`Done. Choose a new one at http://localhost:${env.port}/admin`);
  } else if (cmd === "user" && sub === "list") {
    console.log(JSON.stringify(db.listUsers(), null, 2));
  } else if (cmd === "user" && (sub === "block" || sub === "unblock")) {
    console.log(JSON.stringify(db.updateUser(arg("id"), { disabled: sub === "block" }), null, 2));
  } else if (cmd === "key" && sub === "issue") {
    const who = arg("user");
    const user = db.getUser(who) || db.getUserByLogin(who);
    if (!user) throw new Error("Unknown user");
    const issued = db.issueKey(user.id, arg("label", "default"));
    console.log("Store this key now. It will not be shown again.");
    console.log(issued.plaintext);
    console.log(JSON.stringify(issued.key, null, 2));
  } else if (cmd === "key" && sub === "revoke") {
    db.revokeKey(arg("id"));
    console.log("Revoked");
  } else if (cmd === "key" && sub === "list") {
    console.log(JSON.stringify(db.listKeys(arg("user") || undefined), null, 2));
  } else if (cmd === "job" && sub === "list") {
    const who = arg("user");
    const user = who ? db.getUser(who) || db.getUserByLogin(who) : null;
    console.log(JSON.stringify(db.listJobs({ userId: user?.id, limit: 100 }), null, 2));
  } else {
    usage();
    process.exitCode = 1;
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  db.close();
}
