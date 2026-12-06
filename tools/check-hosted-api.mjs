import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const index = line.indexOf("=");
      return [line.slice(0, index), line.slice(index + 1)];
    }),
);
const base = env.VITE_SUPABASE_URL;
const headers = { apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY };
const ocean = await fetch(`${base}/rest/v1/rpc/ocean_projects`, {
  method: "POST",
  headers: { ...headers, "Content-Type": "application/json" },
  body: JSON.stringify({
    p_query: "",
    p_category: "",
    p_offset: 0,
    p_id: null,
  }),
});
if (!ocean.ok) throw new Error(`Public ocean unavailable: ${ocean.status}`);
const publicProjects = await ocean.json();
if (
  !Array.isArray(publicProjects) ||
  publicProjects.some((p) => "owner_id" in p || "retained" in p)
)
  throw new Error("Unexpected public project fields");
console.log(
  "Public ocean: anonymous browsing available; private metadata excluded.",
);
for (const table of ["projects", "project_resources"]) {
  const response = await fetch(`${base}/rest/v1/${table}?select=id&limit=1`, {
    headers,
  });
  const body = await response.json();
  if (![401, 403].includes(response.status) || body.code !== "42501") {
    throw new Error(
      `Unexpected anonymous access for ${table}: ${response.status}`,
    );
  }
  console.log(
    `${table}: anonymous access correctly denied (${response.status}).`,
  );
}
const auth = await fetch(`${base}/auth/v1/settings`, { headers });
if (!auth.ok) throw new Error(`Authentication endpoint failed: ${auth.status}`);
const settings = await auth.json();
if (!settings.external?.email || settings.disable_signup)
  throw new Error("Email sign-in/sign-up unavailable.");
console.log(
  `Authentication: email enabled; email confirmation ${settings.mailer_autoconfirm ? "disabled" : "required"}.`,
);
