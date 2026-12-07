import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createClient } from "@supabase/supabase-js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.set("trust proxy", 1);

const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!JWT_SECRET || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Missing required environment variables: JWT_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false }
});

const allowedOrigins = new Set([
  "capacitor://localhost",
  "http://localhost",
  "https://localhost",
  ...(process.env.CORS_ORIGIN || "").split(",").map(x => x.trim()).filter(Boolean),
  ...(process.env.PUBLIC_APP_URL || "").split(",").map(x => x.trim()).filter(Boolean)
]);

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin) || /^https:\/\/[a-z0-9-]+\.onrender\.com$/i.test(origin)) return callback(null, true);
    return callback(new Error("Origin not allowed"));
  },
  methods: ["GET", "POST", "PUT", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"]
}));
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "https:", "blob:"],
      styleSrc: ["'self'", "'unsafe-inline'", "https:"],
      imgSrc: ["'self'", "data:", "https:", "blob:"],
      fontSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'", "https:", "wss:"],
      frameSrc: ["'self'", "https:"]
    }
  }
}));
app.use(express.json({ limit: "1mb" }));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: "draft-8", legacyHeaders: false });
const apiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false });
app.use("/api", apiLimiter);

function fail(res, status, error) { return res.status(status).json({ error }); }
function cleanUsername(value) {
  return String(value || "").trim().toLowerCase();
}
function validUsername(value) {
  return /^[a-z0-9_]{3,24}$/.test(value);
}
function signToken(user) {
  return jwt.sign({ sub: user.id, username: user.username, display: user.display }, JWT_SECRET, { expiresIn: "30d", issuer: "helo" });
}
function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return fail(res, 401, "برای استفاده از این بخش وارد حساب شو.");
  try {
    req.user = jwt.verify(token, JWT_SECRET, { issuer: "helo" });
    next();
  } catch {
    return fail(res, 401, "نشست معتبر نیست؛ دوباره وارد شو.");
  }
}
async function dbError(error) {
  console.error("Database operation failed:", error?.message || error);
}

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "helo-api", version: "2.1.0" }));

app.post("/api/register", authLimiter, async (req, res) => {
  try {
    const username = cleanUsername(req.body?.username);
    const password = String(req.body?.password || "");
    const display = String(req.body?.display || username).trim().slice(0, 50);
    if (!validUsername(username)) return fail(res, 400, "نام کاربری باید ۳ تا ۲۴ حرف انگلیسی، عدد یا زیرخط باشد.");
    if (password.length < 8 || password.length > 128) return fail(res, 400, "رمز عبور باید حداقل ۸ کاراکتر باشد.");
    const password_hash = await bcrypt.hash(password, 12);
    const { data: user, error } = await supabase.from("helo_users")
      .insert({ username, password_hash, display: display || username })
      .select("id, username, display")
      .single();
    if (error) {
      if (error.code === "23505") return fail(res, 409, "این نام کاربری قبلاً ثبت شده است.");
      await dbError(error);
      return fail(res, 500, "ساخت حساب انجام نشد. کمی بعد دوباره تلاش کن.");
    }
    const state = req.body?.state && typeof req.body.state === "object" && !Array.isArray(req.body.state) ? req.body.state : {};
    const updated = Number(req.body?.updated || Date.now());
    const xp = Number(req.body?.xp || 0);
    const level = Number(req.body?.level || 1);
    const { error: stateError } = await supabase.from("helo_states").insert({ user_id: user.id, state, updated, xp, level });
    if (stateError) await dbError(stateError);
    return res.status(201).json({ token: signToken(user), username: user.username, display: user.display, state, updated });
  } catch (error) {
    console.error("Register error:", error);
    return fail(res, 500, "خطای غیرمنتظره در ساخت حساب.");
  }
});

app.post("/api/login", authLimiter, async (req, res) => {
  try {
    const username = cleanUsername(req.body?.username);
    const password = String(req.body?.password || "");
    if (!validUsername(username) || !password) return fail(res, 400, "نام کاربری یا رمز عبور را بررسی کن.");
    const { data: user, error } = await supabase.from("helo_users")
      .select("id, username, display, password_hash")
      .eq("username", username).maybeSingle();
    if (error) { await dbError(error); return fail(res, 500, "ورود در حال حاضر ممکن نیست."); }
    if (!user || !(await bcrypt.compare(password, user.password_hash))) return fail(res, 401, "نام کاربری یا رمز عبور اشتباه است.");
    const { data: saved, error: stateError } = await supabase.from("helo_states")
      .select("state, updated").eq("user_id", user.id).maybeSingle();
    if (stateError) { await dbError(stateError); return fail(res, 500, "دریافت اطلاعات حساب انجام نشد."); }
    return res.json({ token: signToken(user), username: user.username, display: user.display, state: saved?.state || null, updated: saved?.updated || 0 });
  } catch (error) {
    console.error("Login error:", error);
    return fail(res, 500, "خطای غیرمنتظره در ورود.");
  }
});

app.get("/api/state", requireAuth, async (req, res) => {
  const { data, error } = await supabase.from("helo_states")
    .select("state, updated").eq("user_id", req.user.sub).maybeSingle();
  if (error) { await dbError(error); return fail(res, 500, "دریافت اطلاعات ذخیره‌شده انجام نشد."); }
  return res.json({ state: data?.state || null, updated: data?.updated || 0 });
});

app.put("/api/state", requireAuth, async (req, res) => {
  const state = req.body?.state;
  const updated = Number(req.body?.updated);
  if (!state || typeof state !== "object" || Array.isArray(state) || !Number.isFinite(updated)) return fail(res, 400, "ساختار اطلاعات ارسالی معتبر نیست.");
  const { data: current, error: readError } = await supabase.from("helo_states")
    .select("updated").eq("user_id", req.user.sub).maybeSingle();
  if (readError) { await dbError(readError); return fail(res, 500, "بررسی نسخه اطلاعات انجام نشد."); }
  if (current && Number(current.updated || 0) > updated) return res.status(409).json({ error: "اطلاعات جدیدتری روی سرور وجود دارد." });
  const row = {
    user_id: req.user.sub,
    state,
    updated,
    xp: Math.max(0, Math.min(10000000, Number(req.body?.xp || 0))),
    level: Math.max(1, Math.min(1000, Number(req.body?.level || 1)))
  };
  const { error } = await supabase.from("helo_states").upsert(row, { onConflict: "user_id" });
  if (error) { await dbError(error); return fail(res, 500, "ذخیره اطلاعات انجام نشد."); }
  return res.json({ ok: true, updated });
});

app.post("/api/password", requireAuth, authLimiter, async (req, res) => {
  try {
    const oldPassword = String(req.body?.old || "");
    const newPassword = String(req.body?.new || "");
    if (newPassword.length < 8 || newPassword.length > 128) return fail(res, 400, "رمز جدید باید حداقل ۸ کاراکتر باشد.");
    const { data: user, error } = await supabase.from("helo_users")
      .select("password_hash").eq("id", req.user.sub).single();
    if (error || !user) return fail(res, 404, "حساب کاربری پیدا نشد.");
    if (!(await bcrypt.compare(oldPassword, user.password_hash))) return fail(res, 401, "رمز فعلی اشتباه است.");
    const password_hash = await bcrypt.hash(newPassword, 12);
    const { error: updateError } = await supabase.from("helo_users").update({ password_hash }).eq("id", req.user.sub);
    if (updateError) { await dbError(updateError); return fail(res, 500, "تغییر رمز انجام نشد."); }
    return res.json({ ok: true });
  } catch (error) {
    console.error("Password update error:", error);
    return fail(res, 500, "خطا در تغییر رمز.");
  }
});

app.post("/api/logout", (_req, res) => res.json({ ok: true }));

app.get("/api/leaderboard", requireAuth, async (_req, res) => {
  const { data, error } = await supabase.from("helo_states")
    .select("xp, level, helo_users!inner(username, display)")
    .order("xp", { ascending: false }).limit(50);
  if (error) { await dbError(error); return fail(res, 500, "دریافت جدول رتبه‌بندی انجام نشد."); }
  return res.json({ rows: (data || []).map(row => ({
    username: row.helo_users.username,
    display: row.helo_users.display,
    xp: row.xp || 0,
    level: row.level || 1
  })) });
});

app.get("/api/ai/status", (_req, res) => res.json({ mode: "off", why: "ai_provider_not_configured" }));
app.post("/api/ai", requireAuth, (_req, res) => fail(res, 503, "دستیار هوشمند هنوز پیکربندی نشده است."));

app.use(express.static(path.join(__dirname, "dist"), { extensions: ["html"] }));
app.get("/", (_req, res) => res.sendFile(path.join(__dirname, "dist", "index.html")));
app.use((req, res) => {
  if (req.path.startsWith("/api/")) return fail(res, 404, "مسیر API پیدا نشد.");
  return res.status(404).send("صفحه پیدا نشد.");
});

app.listen(PORT, "0.0.0.0", () => console.log(`HELO server listening on port ${PORT}`));
