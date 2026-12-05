import { createClient } from "npm:@supabase/supabase-js@2";

const URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const INITIAL_ADMIN_EMAIL = "didaktik1234@gmail.com";
const adminDb = createClient(URL, SERVICE, { auth: { persistSession: false } });
const authDb = createClient(URL, ANON, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-worker-session",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });
const hex = (bytes: Uint8Array) => [...bytes].map((x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (value: string) => new Uint8Array((value.match(/.{2}/g) || []).map((x) => parseInt(x, 16)));

async function sha256(value: string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}
async function pinHash(pin: string, salt: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: fromHex(salt), iterations: 210000 }, key, 256)));
}
function randomHex(bytes: number) {
  const value = new Uint8Array(bytes);
  crypto.getRandomValues(value);
  return hex(value);
}
async function authUser(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await authDb.auth.getUser(token);
  return !error ? data.user : null;
}
async function adminUser(req: Request) {
  const user = await authUser(req);
  return user?.app_metadata?.role === "admin" ? user : null;
}
async function workerSession(req: Request) {
  const token = req.headers.get("x-worker-session") || "";
  if (token.length < 40) return null;
  const { data, error } = await adminDb.from("worker_sessions_private")
    .select("employee_id,expires_at")
    .eq("token_hash", await sha256(token))
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  return error || !data ? null : { ...data, token };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json();
    const action = body.action;

    if (action === "bootstrap-admin") {
      const user = await authUser(req);
      if (!user || user.email?.toLowerCase() !== INITIAL_ADMIN_EMAIL.toLowerCase() || !user.email_confirmed_at) {
        return reply({ error: "Use the verified administrator email to set up this application." }, 403);
      }
      const { data: users, error } = await adminDb.auth.admin.listUsers({ page: 1, perPage: 100 });
      if (error) throw error;
      const currentAdmins = users.users.filter((candidate) => candidate.app_metadata?.role === "admin");
      if (currentAdmins.length && !currentAdmins.some((candidate) => candidate.id === user.id)) {
        return reply({ error: "An administrator is already configured." }, 409);
      }
      if (user.app_metadata?.role !== "admin") {
        const { error: updateError } = await adminDb.auth.admin.updateUserById(user.id, {
          app_metadata: { ...user.app_metadata, role: "admin" },
        });
        if (updateError) throw updateError;
      }
      return reply({ ok: true, refreshSession: true });
    }

    if (action === "set-pin") {
      if (!await adminUser(req)) return reply({ error: "Unauthorized" }, 401);
      const { employeeId, pin } = body;
      if (typeof employeeId !== "string" || typeof pin !== "string" || !/^\d{4}$/.test(pin)) {
        return reply({ error: "PIN must contain exactly four digits." }, 400);
      }
      const { data: employee, error: employeeError } = await adminDb.from("employees")
        .select("id").eq("id", employeeId).eq("is_active", true).maybeSingle();
      if (employeeError || !employee) return reply({ error: "Employee not found." }, 404);
      const salt = randomHex(16);
      const hash = await pinHash(pin, salt);
      const { error } = await adminDb.from("worker_credentials_private").upsert({
        employee_id: employeeId, pin_salt: salt, pin_hash: hash, failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      return reply({ ok: true });
    }

    if (action === "worker-login") {
      const { employeeId, pin } = body;
      if (typeof employeeId !== "string" || typeof pin !== "string" || !/^\d{4}$/.test(pin)) {
        return reply({ error: "Invalid employee or PIN." }, 400);
      }
      const { data: credential, error } = await adminDb.from("worker_credentials_private")
        .select("pin_salt,pin_hash,failed_attempts,locked_until").eq("employee_id", employeeId).maybeSingle();
      if (error) throw error;
      if (!credential) return reply({ error: "Invalid employee or PIN." }, 401);
      if (credential.locked_until && new Date(credential.locked_until).getTime() > Date.now()) {
        return reply({ error: "Too many attempts. Try again later." }, 429);
      }
      const valid = await pinHash(pin, credential.pin_salt) === credential.pin_hash;
      if (!valid) {
        const attempts = credential.failed_attempts + 1;
        const { error: updateError } = await adminDb.from("worker_credentials_private").update({
          failed_attempts: attempts >= 5 ? 0 : attempts,
          locked_until: attempts >= 5 ? new Date(Date.now() + 900000).toISOString() : null,
        }).eq("employee_id", employeeId);
        if (updateError) throw updateError;
        return reply({ error: attempts >= 5 ? "Account locked for 15 minutes." : "Invalid PIN." }, 401);
      }
      const { data: employee, error: employeeError } = await adminDb.from("employees")
        .select("id,display_name,color,is_readonly").eq("id", employeeId).eq("is_active", true).maybeSingle();
      if (employeeError || !employee) return reply({ error: "Employee is inactive." }, 401);
      await adminDb.from("worker_credentials_private").update({ failed_attempts: 0, locked_until: null }).eq("employee_id", employeeId);
      const token = randomHex(32);
      const expiresAt = new Date(Date.now() + 43200000).toISOString();
      const { error: sessionError } = await adminDb.from("worker_sessions_private").insert({
        token_hash: await sha256(token), employee_id: employeeId, expires_at: expiresAt,
      });
      if (sessionError) throw sessionError;
      return reply({ token, expiresAt, employee });
    }

    if (action === "worker-data") {
      const session = await workerSession(req);
      if (!session) return reply({ error: "Session expired. Please sign in again." }, 401);
      const { from, to } = body;
      if (typeof from !== "string" || typeof to !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
        return reply({ error: "Invalid date range." }, 400);
      }
      const [{ data: employees, error: e }, { data: shifts, error: s }, { data: viewer, error: v }, { data: stores, error: st }] = await Promise.all([
        adminDb.from("employees").select("id,display_name,color,is_readonly").eq("is_active", true).order("created_at"),
        adminDb.from("shifts").select("id,employee_id,shift_date,store_id,start_time,end_time").gte("shift_date", from).lte("shift_date", to),
        adminDb.from("employees").select("is_readonly").eq("id", session.employee_id).maybeSingle(),
        adminDb.from("stores").select("id,name,color,sort_order").eq("is_active", true).order("sort_order"),
      ]);
      if (e || s || v || st) throw e || s || v || st;
      return reply({ employeeId: session.employee_id, readOnly: !!viewer?.is_readonly, employees: (employees || []).filter((x) => !x.is_readonly), shifts, stores });
    }

    if (action === "worker-set-shift") {
      const session = await workerSession(req);
      if (!session) return reply({ error: "Session expired. Please sign in again." }, 401);
      const { data: access, error: accessError } = await adminDb.from("employees")
        .select("is_readonly").eq("id", session.employee_id).maybeSingle();
      if (accessError) throw accessError;
      if (access?.is_readonly) return reply({ error: "This account is read-only." }, 403);
      const { date, storeId, assigned, startTime = "10:00", endTime = "22:00" } = body;
      const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || typeof storeId !== "string" || !uuid.test(storeId) || typeof assigned !== "boolean") {
        return reply({ error: "Invalid shift details." }, 400);
      }
      const { data: store, error: storeError } = await adminDb.from("stores").select("id").eq("id", storeId).eq("is_active", true).maybeSingle();
      if (storeError) throw storeError;
      if (!store) return reply({ error: "Store not found." }, 404);
      const validTime = (value: string) => typeof value === "string" && /^([01]\d|2[0-3]):(00|30)$/.test(value);
      if (assigned && (!validTime(startTime) || !validTime(endTime) || startTime >= endTime)) return reply({ error: "Enter valid times; the end must be after the start." }, 400);
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      const yesterdayDate = new Date(today + "T00:00:00Z");
      yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
      const yesterday = yesterdayDate.toISOString().slice(0, 10);
      if (date === yesterday) {
        if (!assigned) return reply({ error: "You cannot remove yesterday's shift." }, 403);
        const { data: existing, error: lookupError } = await adminDb.from("shifts").select("start_time")
          .eq("employee_id", session.employee_id).eq("shift_date", date).eq("store_id", storeId).maybeSingle();
        if (lookupError) throw lookupError;
        if (!existing) return reply({ error: "You cannot add a shift for yesterday." }, 403);
        const existingStart = String(existing.start_time).slice(0, 5);
        if (startTime !== existingStart || !validTime(endTime) || endTime <= existingStart) return reply({ error: "You can only change yesterday's end time." }, 403);
        const { error } = await adminDb.from("shifts").update({ end_time: endTime })
          .eq("employee_id", session.employee_id).eq("shift_date", date).eq("store_id", storeId);
        if (error) throw error;
        return reply({ ok: true });
      }
      if (date < today) return reply({ error: "Only an administrator can edit older shifts." }, 403);
      const result = assigned
        ? await adminDb.from("shifts").upsert({ employee_id: session.employee_id, shift_date: date, store_id: storeId, start_time: startTime, end_time: endTime }, { onConflict: "employee_id,shift_date,store_id" })
        : await adminDb.from("shifts").delete().eq("employee_id", session.employee_id).eq("shift_date", date).eq("store_id", storeId);
      if (result.error) throw result.error;
      return reply({ ok: true });
    }

    if (action === "worker-logout") {
      if (sessionToken(req)) await adminDb.from("worker_sessions_private").delete().eq("token_hash", await sha256(sessionToken(req)));
      return reply({ ok: true });
    }
    return reply({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error(error);
    return reply({ error: "Internal server error." }, 500);
  }
});

function sessionToken(req: Request) {
  return req.headers.get("x-worker-session") || "";
}
