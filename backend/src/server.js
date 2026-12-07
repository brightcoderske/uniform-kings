import "dotenv/config";
import express from "express";
import session from "express-session";
import MySQLStoreFactory from "express-mysql-session";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import { rateLimit } from "express-rate-limit";
import bcrypt from "bcryptjs";
import multer from "multer";
import { nanoid } from "nanoid";
import { mkdir, readFile, unlink } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import PDFDocument from "pdfkit";
import { pool, rows, one } from "./db.js";
import { sendEmail, welcomeEmail, resetEmail } from "./email.js";
import { NEW_TABLES, NEW_COLUMNS } from "./schema-extra.js";
const app = express(),
  prod = process.env.NODE_ENV === "production",
  origins = (process.env.FRONTEND_URL || "http://localhost:5173")
    .split(",")
    .map((x) => x.trim());
if (prod && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET === "replace-with-at-least-32-random-characters"))
  throw new Error("SESSION_SECRET must be set to a private random value in production.");
if (prod && process.env.SESSION_SECRET.length < 32)
  console.warn("SESSION_SECRET is shorter than 32 characters; replace it with a longer random value.");
const uploadsPath = fileURLToPath(new URL("../uploads/", import.meta.url));
await mkdir(uploadsPath, { recursive: true });
app.set("trust proxy", 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(compression());
app.use(
  cors({
    origin: (o, cb) =>
      !o || origins.includes(o)
        ? cb(null, true)
        : cb(new Error("Origin not allowed")),
    credentials: true,
  }),
);
app.use(express.json({ limit: "300kb" }));
app.use(express.urlencoded({ extended: false }));
const cleanInput = (value, key = "") => {
  if (typeof value === "string") {
    const cleaned = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
    return key === "password" ? cleaned.slice(0, 200) : cleaned.trim().slice(0, 5000);
  }
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => cleanInput(item));
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).slice(0, 100).map(([k, v]) => [k, cleanInput(v, k)]));
  return value;
};
app.use((req, res, next) => {
  req.body = cleanInput(req.body);
  next();
});
// Admin uploads get a unique timestamped name and are never overwritten, so browsers
// can keep them for a year. Other files (e.g. the catalogue launch images) keep 7 days.
app.use("/uploads", express.static(uploadsPath, {
  maxAge: "7d",
  setHeaders: (res, filePath) => {
    if (/^\d{13}-[\w-]{8}\.\w+$/.test(basename(filePath))) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  },
}));
const Store = MySQLStoreFactory(session),
  store = new Store({ createDatabaseTable: true }, pool);
app.use(
  session({
    name: "uk.sid",
    secret: process.env.SESSION_SECRET || "development-secret-change-me",
    resave: false,
    saveUninitialized: false,
    store,
    cookie: {
      httpOnly: true,
      secure: prod,
      sameSite: prod ? "none" : "lax",
      maxAge: 1209600000,
    },
  }),
);
const limit = rateLimit({
    windowMs: 15 * 60000,
    limit: 20,
    standardHeaders: "draft-8",
  }),
  auth = (req, res, next) =>
    req.session.user
      ? next()
      : res.status(401).json({ error: "Sign in required" }),
  slugify = (s) =>
    String(s || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 190),
  ok = (res, data) => res.json({ data });
const STAFF_ROLES = ["super_admin", "store_manager", "sales", "stock_manager", "delivery_manager", "support", "accountant"],
  USER_ROLES = ["customer", ...STAFF_ROLES];
const httpError = (status, message) => Object.assign(new Error(message), { status, expose: true });
// A super admin can change roles or block accounts at any time, so access checks
// read the current account instead of trusting what was stored at login.
const refreshSessionUser = async (req) => {
  if (!req.session.user) return null;
  const user = await one(`SELECT id,name,email,role,status FROM users WHERE id=?`, [req.session.user.id]);
  req.session.user = user && user.status === "active" ? { id: user.id, name: user.name, email: user.email, role: user.role } : null;
  return req.session.user;
};
const requireRole = (roles, error) => async (req, res, next) => {
  try {
    const user = await refreshSessionUser(req);
    if (user && roles.includes(user.role)) return next();
    res.status(403).json({ error });
  } catch (e) { next(e); }
};
const staff = requireRole(STAFF_ROLES, "Staff access required"),
  superAdmin = requireRole(["super_admin"], "Super admin access required");
// Stock lives on each size/colour option; the product total is kept as their sum.
const syncProductStock = (conn, productId) =>
  conn.execute(`UPDATE products SET stock=(SELECT COALESCE(SUM(stock),0) FROM product_variants WHERE product_id=? AND is_active=1) WHERE id=?`, [productId, productId]);
const storage = multer.diskStorage({
    destination: uploadsPath,
    filename: (req, file, cb) =>
      cb(
        null,
        `${Date.now()}-${nanoid(8)}${extname(file.originalname).toLowerCase()}`,
      ),
  }),
  upload = multer({
    storage,
    limits: { fileSize: 2 * 1024 * 1024, files: 16 },
    fileFilter: (req, f, cb) =>
      cb(
        null,
        ["image/jpeg", "image/png", "image/webp", "image/avif"].includes(
          f.mimetype,
        ),
      ),
  });
// Product imports are CSV, so they need their own filter rather than the image one.
const uploadData = multer({
  storage,
  limits: { fileSize: 4 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) =>
    cb(null, ["text/csv", "application/csv", "application/vnd.ms-excel", "text/plain"].includes(file.mimetype) || /\.csv$/i.test(file.originalname)),
});
const removeUploadedFile = async (imagePath) => {
  if (!String(imagePath || "").startsWith("/uploads/")) return;
  try { await unlink(join(uploadsPath, basename(imagePath))); } catch (error) { if (error.code !== "ENOENT") console.error("Could not remove uploaded image", error); }
};
const ensureSchema = async () => {
  const c = await pool.getConnection();
  try {
    // Several app processes can start together; only one may migrate at a time.
    await c.query("SELECT GET_LOCK('uniform_kings_schema', 30)");
    for (const statement of NEW_TABLES) await c.query(statement);
    for (const [table, column, definition] of NEW_COLUMNS) {
      const [existing] = await c.query(`SHOW COLUMNS FROM \`${table}\` LIKE ?`, [column]);
      if (!existing.length) await c.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
    }
    // Checkout needs at least one delivery zone and pickup point to price with.
    const [[zoneCount]] = await c.query("SELECT COUNT(*) total FROM delivery_zones");
    if (!zoneCount.total)
      await c.query(`INSERT INTO delivery_zones(name,county,towns,fee,free_over,lead_time,sort_order) VALUES ('Nairobi CBD & environs','Nairobi','CBD, Westlands, Kilimani, South B, South C',250,8000,'1-2 working days',10),('Greater Nairobi','Nairobi','Ruiru, Kikuyu, Rongai, Athi River',400,10000,'2-3 working days',20),('Countrywide courier','All counties','Collected at the nearest courier office',550,15000,'2-4 working days',30)`);
    const [[pickupCount]] = await c.query("SELECT COUNT(*) total FROM pickup_locations");
    if (!pickupCount.total)
      await c.query(`INSERT INTO pickup_locations(name,address,county,opening_hours,sort_order) VALUES ('Uniform Kings Shop','Main shop counter','Nairobi','Mon-Sat, 8:30am - 6:00pm',10)`);
    const [checkoutColumn] = await c.query("SHOW COLUMNS FROM orders LIKE 'mpesa_checkout_request_id'");
    if (!checkoutColumn.length) await c.query("ALTER TABLE orders ADD COLUMN mpesa_checkout_request_id VARCHAR(80) NULL UNIQUE AFTER checkout_method");
    const [[migrated]] = await c.query("SELECT COUNT(*) done FROM settings WHERE setting_key='variant_stock_migrated'");
    if (!migrated.done) {
      // Stock used to be kept on the product with every option left at 0. Copy the
      // product quantity onto each of its options once so nothing becomes unsellable;
      // staff should then recount stock per size and colour.
      await c.beginTransaction();
      await c.query("UPDATE product_variants v JOIN products p ON p.id=v.product_id JOIN (SELECT product_id FROM product_variants GROUP BY product_id HAVING MAX(stock)=0) unstocked ON unstocked.product_id=v.product_id SET v.stock=p.stock WHERE p.stock>0");
      await c.query("UPDATE products p SET stock=(SELECT COALESCE(SUM(v.stock),0) FROM product_variants v WHERE v.product_id=p.id AND v.is_active=1) WHERE EXISTS(SELECT 1 FROM product_variants v WHERE v.product_id=p.id)");
      await c.query("INSERT INTO settings(setting_key,setting_value) VALUES('variant_stock_migrated','1')");
      await c.commit();
    }
  } catch (error) {
    await c.rollback();
    throw error;
  } finally {
    await c.query("SELECT RELEASE_LOCK('uniform_kings_schema')").catch(() => {});
    c.release();
  }
};
await ensureSchema().catch((error) => console.error("Database schema update failed", error));
app.get("/api/health", async (req, res) => {
  await one("SELECT 1 ok");
  res.json({ status: "ok" });
});
const MPESA_KEYS = ["MPESA_CONSUMER_KEY", "MPESA_CONSUMER_SECRET", "MPESA_SHORTCODE", "MPESA_PASSKEY", "MPESA_CALLBACK_URL"];
const mpesaConfigured = () => MPESA_KEYS.every((key) => process.env[key]);
const mpesaRequest = async (path, body) => {
  const base = process.env.MPESA_ENVIRONMENT === "production" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke";
  const authHeader = Buffer.from(`${process.env.MPESA_CONSUMER_KEY}:${process.env.MPESA_CONSUMER_SECRET}`).toString("base64");
  const tokenResponse = await fetch(`${base}/oauth/v1/generate?grant_type=client_credentials`, { headers: { Authorization: `Basic ${authHeader}` } });
  if (!tokenResponse.ok) throw new Error("Unable to obtain an M-Pesa access token.");
  const token = (await tokenResponse.json()).access_token;
  const timestamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const password = Buffer.from(`${process.env.MPESA_SHORTCODE}${process.env.MPESA_PASSKEY}${timestamp}`).toString("base64");
  const response = await fetch(`${base}${path}`, { method:"POST", headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"}, body:JSON.stringify({BusinessShortCode:process.env.MPESA_SHORTCODE,Password:password,Timestamp:timestamp,...body}) });
  return { accepted: response.ok, data: await response.json().catch(() => ({})) };
};
// The callback URL is public, so nothing in its body is trusted: the result is
// confirmed with Safaricom for a payment request this server created. That request
// was issued for the order total, so a successful result also confirms the amount.
const confirmMpesaPayment = async (checkoutRequestId, receiptNumber) => {
  const order = await one(`SELECT * FROM orders WHERE mpesa_checkout_request_id=?`, [checkoutRequestId]);
  if (!order || order.payment_status === "paid") return;
  let result = null;
  for (let attempt = 0; attempt < 3 && !result; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 5000));
    const { data } = await mpesaRequest("/mpesa/stkpushquery/v1/query", { CheckoutRequestID: checkoutRequestId });
    if (data.ResultCode !== undefined) result = data;
  }
  if (!result) return console.error(`M-Pesa payment ${checkoutRequestId} for ${order.order_number} could not be confirmed yet.`);
  if (String(result.ResultCode) !== "0") {
    await rows(`UPDATE orders SET payment_status='failed' WHERE id=? AND payment_status='pending'`, [order.id]);
    return;
  }
  const receipt = /^[A-Z0-9]{6,20}$/.test(String(receiptNumber || "")) ? receiptNumber : "confirmed";
  const updated = await rows(`UPDATE orders SET payment_status='paid',status=IF(status='pending_payment','paid',status),notes=CONCAT(COALESCE(notes,''), ?) WHERE id=? AND payment_status<>'paid'`, [`\nM-Pesa receipt: ${receipt}`, order.id]);
  if (!updated.affectedRows) return;
  const html = `<h2>Payment received</h2><p>We have received your M-Pesa payment for order <b>${order.order_number}</b>.</p><p>Total paid: <b>KES ${Number(order.total).toLocaleString("en-KE")}</b></p><p>Thank you for choosing Uniform Kings.</p>`;
  if (order.email) sendEmail({ to: order.email, subject: `Payment received - ${order.order_number}`, html }).catch(console.error);
  if (process.env.ADMIN_EMAIL) sendEmail({ to: process.env.ADMIN_EMAIL, subject: `M-Pesa payment received - ${order.order_number}`, html }).catch(console.error);
};
app.post("/api/payments/mpesa/callback", (req, res) => {
  res.json({ ResultCode: 0, ResultDesc: "Accepted" });
  const callback = req.body?.Body?.stkCallback || req.body?.stkCallback || {};
  const checkoutRequestId = String(callback.CheckoutRequestID || "");
  if (!checkoutRequestId || !mpesaConfigured()) return;
  const receiptNumber = (callback.CallbackMetadata?.Item || []).find((item) => item?.Name === "MpesaReceiptNumber")?.Value;
  confirmMpesaPayment(checkoutRequestId, receiptNumber).catch((error) => console.error("M-Pesa callback error", error));
});
app.post("/api/payments/mpesa/initiate", auth, async (req, res, next) => {
  try {
    if (!mpesaConfigured()) return res.status(503).json({ error: "M-Pesa is not configured yet. Add the Daraja credentials and public callback URL." });
    const order = await one(`SELECT * FROM orders WHERE order_number=? AND user_id=?`, [String(req.body.order_number || ""), req.session.user.id]);
    if (!order) return res.status(404).json({ error: "Order not found." });
    if (order.payment_status === "paid") return res.status(409).json({ error: "This order has already been paid." });
    const phone = String(order.phone).replace(/\D/g, "").replace(/^0/, "254").replace(/^\+/, "");
    const { accepted, data } = await mpesaRequest("/mpesa/stkpush/v1/processrequest", { TransactionType:"CustomerPayBillOnline", Amount:Math.max(1,Math.round(order.total)), PartyA:phone, PartyB:process.env.MPESA_SHORTCODE, PhoneNumber:phone, CallBackURL:process.env.MPESA_CALLBACK_URL, AccountReference:order.order_number, TransactionDesc:"Uniform Kings order" });
    if (!accepted || data.ResponseCode !== "0") return res.status(400).json({ error: data.errorMessage || data.ResponseDescription || "M-Pesa did not accept the payment request." });
    await rows(`UPDATE orders SET mpesa_checkout_request_id=?,notes=CONCAT(COALESCE(notes,''), ?) WHERE id=?`, [data.CheckoutRequestID, `\nM-Pesa CheckoutRequestID: ${data.CheckoutRequestID}`, order.id]);
    ok(res, { message:"M-Pesa prompt sent to the customer phone.", checkout_request_id:data.CheckoutRequestID });
  } catch (error) { next(error); }
});
/* ---------- Notifications ---------- */
const STATUS_LABELS = {
  pending_payment: "Pending payment", paid: "Paid", processing: "Processing",
  awaiting_personalisation: "Awaiting personalisation", ready_dispatch: "Ready for dispatch",
  dispatched: "Dispatched", ready_pickup: "Ready for pickup", delivered: "Delivered",
  completed: "Completed", cancelled: "Cancelled", refunded: "Refunded",
};
const money = (value) => `KES ${Number(value || 0).toLocaleString("en-KE")}`;
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[character]);
const orderSummaryHtml = (order, items) =>
  `<table style="width:100%;border-collapse:collapse">${items.map((item) => `<tr><td style="padding:6px 0">${escapeHtml(item.product_name)}${[item.size, item.colour].filter(Boolean).length ? ` <small>(${escapeHtml([item.size, item.colour].filter(Boolean).join(" / "))})</small>` : ""} × ${item.quantity}</td><td align="right">${money(item.line_total)}</td></tr>`).join("")}<tr><td style="padding-top:10px">Subtotal</td><td align="right" style="padding-top:10px">${money(order.subtotal)}</td></tr>${+order.discount ? `<tr><td>Discount${order.coupon_code ? ` (${escapeHtml(order.coupon_code)})` : ""}</td><td align="right">-${money(order.discount)}</td></tr>` : ""}${+order.personalisation_total ? `<tr><td>Personalisation</td><td align="right">${money(order.personalisation_total)}</td></tr>` : ""}<tr><td>Delivery</td><td align="right">${+order.delivery_fee ? money(order.delivery_fee) : "Free"}</td></tr><tr><td><b>Total</b></td><td align="right"><b>${money(order.total)}</b></td></tr></table>`;

const notifyNewOrder = async (orderNumber) => {
  const order = await one(`SELECT * FROM orders WHERE order_number=?`, [orderNumber]);
  if (!order) return;
  const items = await rows(`SELECT product_name,size,colour,quantity,line_total FROM order_items WHERE order_id=?`, [order.id]);
  const site = String(process.env.FRONTEND_URL || "").split(",")[0].replace(/\/$/, "");
  const html = `<h2>Thank you for your order</h2><p>Order <b>${escapeHtml(order.order_number)}</b> has been received.</p>${orderSummaryHtml(order, items)}<p>Delivery method: ${escapeHtml(order.delivery_method || "To be confirmed")}</p>${site ? `<p><a href="${site}/track?order=${encodeURIComponent(order.order_number)}">Track this order</a></p>` : ""}`;
  if (order.email) await sendEmail({ to: order.email, subject: `Order received - ${order.order_number}`, html }).catch(console.error);
  if (process.env.ADMIN_EMAIL)
    await sendEmail({ to: process.env.ADMIN_EMAIL, subject: `New order ${order.order_number} - ${money(order.total)}`, html }).catch(console.error);
  await notifyLowStock();
};

// Staff are told once per restock cycle when an option falls to its low-stock level.
const notifyLowStock = async () => {
  if (!process.env.ADMIN_EMAIL) return;
  const low = await rows(`SELECT p.name,v.size,v.colour,v.stock,v.low_stock_level FROM product_variants v JOIN products p ON p.id=v.product_id WHERE p.status='active' AND v.is_active=1 AND v.stock<=v.low_stock_level ORDER BY v.stock LIMIT 25`);
  if (!low.length) return;
  await sendEmail({
    to: process.env.ADMIN_EMAIL,
    subject: `${low.length} uniform option${low.length === 1 ? " is" : "s are"} low on stock`,
    html: `<h2>Low stock</h2><ul>${low.map((row) => `<li>${escapeHtml(row.name)} ${escapeHtml([row.size, row.colour].filter(Boolean).join(" / "))} — ${row.stock} left</li>`).join("")}</ul>`,
  }).catch(console.error);
};

const notifyOrderStatus = async (orderId) => {
  const order = await one(`SELECT * FROM orders WHERE id=?`, [orderId]);
  if (!order?.email) return;
  const site = String(process.env.FRONTEND_URL || "").split(",")[0].replace(/\/$/, "");
  await sendEmail({
    to: order.email,
    subject: `Order ${order.order_number} is now ${STATUS_LABELS[order.status] || order.status}`,
    html: `<h2>Order update</h2><p>Order <b>${escapeHtml(order.order_number)}</b> is now <b>${escapeHtml(STATUS_LABELS[order.status] || order.status)}</b>.</p>${order.tracking_note ? `<p>${escapeHtml(order.tracking_note)}</p>` : ""}${site ? `<p><a href="${site}/track?order=${encodeURIComponent(order.order_number)}">Track this order</a></p>` : ""}`,
  }).catch(console.error);
};

// Anyone waiting for a size is emailed once as soon as it is back on the shelf.
const sendRestockAlerts = async (variantId) => {
  const variant = await one(`SELECT v.id,v.size,v.colour,v.stock,p.name,p.slug FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.id=?`, [variantId]);
  if (!variant || variant.stock < 1) return;
  const waiting = await rows(`SELECT id,email FROM restock_alerts WHERE variant_id=? AND notified_at IS NULL LIMIT 200`, [variantId]);
  if (!waiting.length) return;
  const site = String(process.env.FRONTEND_URL || "").split(",")[0].replace(/\/$/, "");
  const option = [variant.size, variant.colour].filter(Boolean).join(" / ");
  for (const alert of waiting) {
    await sendEmail({
      to: alert.email,
      subject: `${variant.name} is back in stock`,
      html: `<h2>Back in stock</h2><p><b>${escapeHtml(variant.name)}</b>${option ? ` (${escapeHtml(option)})` : ""} is available again.</p>${site ? `<p><a href="${site}/product/${encodeURIComponent(variant.slug)}">View the product</a></p>` : ""}`,
    }).catch(console.error);
    await rows(`UPDATE restock_alerts SET notified_at=NOW() WHERE id=?`, [alert.id]);
  }
};

app.get("/api/config", async (req, res, next) => {
  try {
    res.set("Cache-Control", "public, max-age=120, stale-while-revalidate=300");
    const data = (await one(`SELECT MAX(CASE WHEN setting_key='site_name' THEN setting_value END) site_name,MAX(CASE WHEN setting_key='whatsapp_number' THEN setting_value END) whatsapp_number,MAX(CASE WHEN setting_key='contact_phone' THEN setting_value END) contact_phone,MAX(CASE WHEN setting_key='contact_email' THEN setting_value END) contact_email FROM settings`)) || {};
    data.categories = await rows(`SELECT name,slug FROM categories WHERE is_active=1 ORDER BY sort_order,name LIMIT 6`);
    ok(res, data);
  } catch (e) { next(e); }
});
app.get("/api/catalog/home", async (req, res, next) => {
  try {
    res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    const [products, categories, schools, heroImages] = await Promise.all([
      rows(
        `SELECT p.*,i.image_path,(SELECT GROUP_CONCAT(image_path ORDER BY sort_order,id SEPARATOR '|') FROM product_images WHERE product_id=p.id) image_paths,(SELECT GROUP_CONCAT(DISTINCT size ORDER BY size SEPARATOR ',') FROM product_variants WHERE product_id=p.id AND is_active=1 AND stock>0) size_list,c.name category_name,c.slug category_slug,s.name school_name FROM products p LEFT JOIN product_images i ON i.id=(SELECT MIN(id) FROM product_images WHERE product_id=p.id) JOIN categories c ON c.id=p.category_id AND c.is_active=1 LEFT JOIN schools s ON s.id=p.school_id WHERE p.status='active' ORDER BY c.sort_order,c.name,p.is_featured DESC,p.is_new DESC,p.updated_at DESC LIMIT 600`,
      ),
      rows(
        `SELECT c.* FROM categories c WHERE c.is_active=1 AND EXISTS(SELECT 1 FROM products p WHERE p.category_id=c.id AND p.status='active') ORDER BY c.sort_order,c.name LIMIT 12`,
      ),
      rows(
        `SELECT * FROM schools WHERE is_active=1 AND is_featured=1 ORDER BY name LIMIT 8`,
      ),
      rows(`SELECT image_path,mobile_image_path,alt_text FROM hero_images WHERE is_active=1 ORDER BY sort_order,id LIMIT 8`),
    ]);
    const [reviews, packages] = await Promise.all([
      rows(`SELECT r.customer_name,r.rating,r.title,r.body,r.is_verified,p.name product_name,p.slug product_slug FROM product_reviews r JOIN products p ON p.id=r.product_id WHERE r.status='published' ORDER BY r.rating DESC,r.created_at DESC LIMIT 6`),
      rows(`SELECT k.*,s.name school_name,s.slug school_slug FROM uniform_packages k LEFT JOIN schools s ON s.id=k.school_id WHERE k.is_active=1 ORDER BY k.name LIMIT 6`),
    ]);
    ok(res, { products, categories, schools, heroImages, reviews, packages });
  } catch (e) {
    next(e);
  }
});
app.get("/api/products", async (req, res, next) => {
  try {
    res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=180");
    const q = String(req.query.q || "").trim(),
      category = String(req.query.category || ""),
      school = String(req.query.school || ""),
      offer = String(req.query.offer || "") === "1";
    let w = [`p.status='active'`],
      p = [];
    if (q) {
      w.push(`(p.name LIKE ? OR p.sku LIKE ? OR s.name LIKE ?)`);
      p.push(...Array(3).fill(`%${q}%`));
    }
    if (category) {
      w.push("c.slug=?");
      p.push(category);
    }
    if (school) {
      w.push("s.slug=?");
      p.push(school);
    }
    if (offer) w.push(`p.compare_price IS NOT NULL AND p.compare_price>p.price`);
    const gender = String(req.query.gender || "");
    if (gender) { w.push("p.gender=?"); p.push(gender); }
    const ageGroup = String(req.query.age_group || "");
    if (ageGroup) { w.push("p.age_group=?"); p.push(ageGroup); }
    const minPrice = Number.parseFloat(req.query.min_price);
    if (Number.isFinite(minPrice)) { w.push("p.price>=?"); p.push(minPrice); }
    const maxPrice = Number.parseFloat(req.query.max_price);
    if (Number.isFinite(maxPrice)) { w.push("p.price<=?"); p.push(maxPrice); }
    const size = String(req.query.size || "");
    if (size) { w.push("EXISTS(SELECT 1 FROM product_variants v WHERE v.product_id=p.id AND v.is_active=1 AND v.size=?)"); p.push(size); }
    const colour = String(req.query.colour || "");
    if (colour) { w.push("EXISTS(SELECT 1 FROM product_variants v WHERE v.product_id=p.id AND v.is_active=1 AND v.colour=?)"); p.push(colour); }
    if (String(req.query.in_stock || "") === "1") w.push("p.stock>0");
    if (String(req.query.new || "") === "1") w.push("p.is_new=1");
    const minRating = Number.parseFloat(req.query.min_rating);
    if (Number.isFinite(minRating)) { w.push("p.rating_average>=?"); p.push(minRating); }
    const sorts = {
      featured: "p.is_featured DESC,p.created_at DESC",
      newest: "p.created_at DESC",
      price_low: "p.price ASC",
      price_high: "p.price DESC",
      rating: "p.rating_average DESC,p.rating_count DESC",
      name: "p.name ASC",
    };
    const order = sorts[String(req.query.sort || "")] || sorts.featured;
    const paged = String(req.query.paged || "") === "1";
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const perPage = Math.min(50, Math.max(1, Number.parseInt(req.query.per_page, 10) || 25));
    if (paged) {
      const count = await one(`SELECT COUNT(*) total FROM products p LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN schools s ON s.id=p.school_id WHERE ${w.join(" AND ")}`, p);
      const items = await rows(`SELECT p.*,i.image_path,(SELECT GROUP_CONCAT(image_path ORDER BY sort_order,id SEPARATOR '|') FROM product_images WHERE product_id=p.id) image_paths,(SELECT GROUP_CONCAT(DISTINCT size ORDER BY size SEPARATOR ',') FROM product_variants WHERE product_id=p.id AND is_active=1 AND stock>0) size_list,c.name category_name,s.name school_name FROM products p LEFT JOIN product_images i ON i.id=(SELECT MIN(id) FROM product_images WHERE product_id=p.id) LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN schools s ON s.id=p.school_id WHERE ${w.join(" AND ")} ORDER BY ${order} LIMIT ${perPage} OFFSET ${(page-1)*perPage}`, p);
      return ok(res, { items, total:Number(count.total), page, per_page:perPage, pages:Math.max(1,Math.ceil(Number(count.total)/perPage)) });
    }
    ok(
      res,
      await rows(
        `SELECT p.*,i.image_path,(SELECT GROUP_CONCAT(image_path ORDER BY sort_order,id SEPARATOR '|') FROM product_images WHERE product_id=p.id) image_paths,(SELECT GROUP_CONCAT(DISTINCT size ORDER BY size SEPARATOR ',') FROM product_variants WHERE product_id=p.id AND is_active=1 AND stock>0) size_list,c.name category_name,s.name school_name FROM products p LEFT JOIN product_images i ON i.id=(SELECT MIN(id) FROM product_images WHERE product_id=p.id) LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN schools s ON s.id=p.school_id WHERE ${w.join(" AND ")} ORDER BY ${order} LIMIT 100`,
        p,
      ),
    );
  } catch (e) {
    next(e);
  }
});
app.get("/api/products/:slug", async (req, res, next) => {
  try {
    res.set("Cache-Control", "public, max-age=120, stale-while-revalidate=300");
    const p = await one(
      `SELECT p.*,c.name category_name,s.name school_name FROM products p LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN schools s ON s.id=p.school_id WHERE p.slug=? AND p.status='active'`,
      [req.params.slug],
    );
    if (!p) return res.status(404).json({ error: "Product not found" });
    p.images = await rows(
      `SELECT * FROM product_images WHERE product_id=? ORDER BY sort_order,id`,
      [p.id],
    );
    p.variants = await rows(
      `SELECT id,size,colour,sku,stock,price_adjustment FROM product_variants WHERE product_id=? AND is_active=1 ORDER BY size,colour`,
      [p.id],
    );
    p.reviews = await rows(
      `SELECT id,customer_name,rating,title,body,is_verified,created_at FROM product_reviews WHERE product_id=? AND status='published' ORDER BY created_at DESC LIMIT 20`,
      [p.id],
    );
    p.related = await rows(
      `SELECT p2.id,p2.name,p2.slug,p2.price,p2.compare_price,p2.stock,p2.is_new,p2.rating_average,i.image_path,(SELECT GROUP_CONCAT(image_path ORDER BY sort_order,id SEPARATOR '|') FROM product_images WHERE product_id=p2.id) image_paths FROM products p2 LEFT JOIN product_images i ON i.id=(SELECT MIN(id) FROM product_images WHERE product_id=p2.id) WHERE p2.status='active' AND p2.id<>? AND (p2.category_id<=>? OR p2.school_id<=>?) ORDER BY p2.school_id<=>? DESC,p2.is_featured DESC,RAND() LIMIT 8`,
      [p.id, p.category_id, p.school_id, p.school_id],
    );
    if (p.school_id) p.school_slug = (await one(`SELECT slug FROM schools WHERE id=?`, [p.school_id]))?.slug || null;
    ok(res, p);
  } catch (e) {
    next(e);
  }
});
app.get("/api/filters", async (req, res, next) => {
  try {
    res.set("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
    const [categories, schools, sizes, colours, genders, price] = await Promise.all([
      rows(
        `SELECT id,name,slug FROM categories WHERE is_active=1 ORDER BY name`,
      ),
      rows(
        `SELECT id,name,slug,location,school_type FROM schools WHERE is_active=1 ORDER BY name`,
      ),
      rows(`SELECT DISTINCT v.size FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.is_active=1 AND v.size<>'' AND p.status='active' ORDER BY v.size LIMIT 60`),
      rows(`SELECT DISTINCT v.colour FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.is_active=1 AND v.colour<>'' AND p.status='active' ORDER BY v.colour LIMIT 60`),
      rows(`SELECT DISTINCT gender FROM products WHERE status='active' AND gender IS NOT NULL AND gender<>'' ORDER BY gender LIMIT 20`),
      one(`SELECT COALESCE(MIN(price),0) min_price,COALESCE(MAX(price),0) max_price FROM products WHERE status='active'`),
    ]);
    ok(res, {
      categories,
      schools,
      sizes: sizes.map((row) => row.size),
      colours: colours.map((row) => row.colour),
      genders: genders.map((row) => row.gender),
      locations: [...new Set(schools.map((school) => school.location).filter(Boolean))].sort(),
      school_types: [...new Set(schools.map((school) => school.school_type).filter(Boolean))].sort(),
      price: price || { min_price: 0, max_price: 0 },
    });
  } catch (e) {
    next(e);
  }
});
app.post("/api/auth/register", limit, async (req, res, next) => {
  try {
    const name = String(req.body.name || "").trim(),
      email = String(req.body.email || "")
        .trim()
        .toLowerCase(),
      password = String(req.body.password || "");
    if (name.length < 2 || !email.includes("@") || password.length < 8)
      return res
        .status(422)
        .json({
          error:
            "Enter your name, a valid email and at least 8 password characters.",
        });
    const hash = await bcrypt.hash(password, 12),
      r = await rows(
        `INSERT INTO users(name,email,password_hash) VALUES(?,?,?)`,
        [name, email, hash],
      );
    req.session.user = { id: r.insertId, name, email, role: "customer" };
    sendEmail({ to: email, subject: "Welcome to Uniform Kings", html: welcomeEmail(name) }).catch(console.error);
    ok(res, req.session.user);
  } catch (e) {
    if (e.code === "ER_DUP_ENTRY")
      return res
        .status(409)
        .json({ error: "An account already exists for that email." });
    next(e);
  }
});
// An account is locked for 15 minutes after 6 failed attempts, so a stolen email
// address cannot be used for password guessing even from many addresses.
const LOGIN_ATTEMPT_LIMIT = 6, LOGIN_LOCK_MINUTES = 15;
app.post("/api/auth/login", limit, async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const ip = String(req.ip || "").slice(0, 64);
    const recent = await one(`SELECT COUNT(*) failures FROM login_attempts WHERE email=? AND succeeded=0 AND created_at>DATE_SUB(NOW(),INTERVAL ? MINUTE)`, [email, LOGIN_LOCK_MINUTES]);
    if (Number(recent?.failures || 0) >= LOGIN_ATTEMPT_LIMIT)
      return res.status(429).json({ error: `Too many failed sign-in attempts. Try again in ${LOGIN_LOCK_MINUTES} minutes or reset your password.` });
    const u = await one(`SELECT * FROM users WHERE email=?`, [email]);
    if (
      !u ||
      u.status !== "active" ||
      !(await bcrypt.compare(String(req.body.password || ""), u.password_hash))
    ) {
      await rows(`INSERT INTO login_attempts(email,ip_address,succeeded) VALUES(?,?,0)`, [email.slice(0, 190), ip]);
      return res.status(401).json({ error: "Email or password is incorrect." });
    }
    await rows(`INSERT INTO login_attempts(email,ip_address,succeeded) VALUES(?,?,1)`, [email.slice(0, 190), ip]);
    await rows(`DELETE FROM login_attempts WHERE email=? AND succeeded=0`, [email]);
    req.session.user = { id: u.id, name: u.name, email: u.email, role: u.role };
    await rows(`UPDATE users SET last_login_at=NOW() WHERE id=?`, [u.id]);
    await rows(`INSERT INTO audit_logs(user_id,action,entity_type,entity_id,ip_address) VALUES(?,'login','user',?,?)`, [u.id, u.id, ip]);
    ok(res, req.session.user);
  } catch (e) {
    next(e);
  }
});
app.post("/api/auth/logout", (req, res) =>
  req.session.destroy(() => ok(res, true)),
);
app.get("/api/auth/me", async (req, res, next) => {
  try { ok(res, await refreshSessionUser(req)); } catch (e) { next(e); }
});
app.post("/api/auth/forgot-password", limit, async (req, res, next) => {
  try {
    const email = String(req.body.email || "").toLowerCase();
    const user = await one(`SELECT id,name,email FROM users WHERE email=? AND status='active'`, [email]);
    if (user) {
      const token = crypto.randomBytes(32).toString("hex");
      const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
      await rows(`UPDATE password_reset_tokens SET used_at=NOW() WHERE user_id=? AND used_at IS NULL`, [user.id]);
      await rows(`INSERT INTO password_reset_tokens(user_id,token_hash,expires_at) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 30 MINUTE))`, [user.id, tokenHash]);
      const url = `${process.env.FRONTEND_URL || "http://localhost:5173"}/reset-password?token=${token}`;
      sendEmail({ to: user.email, subject: "Reset your Uniform Kings password", html: resetEmail(user.name, url) }).catch(console.error);
    }
    ok(res, { message: "If that email is registered, a password-reset link has been sent." });
  } catch (e) { next(e); }
});
app.post("/api/auth/reset-password", limit, async (req, res, next) => {
  try {
    const token = String(req.body.token || ""), password = String(req.body.password || "");
    if (token.length !== 64 || password.length < 8) return res.status(422).json({ error: "Use the secure reset link and a password of at least 8 characters." });
    const hash = crypto.createHash("sha256").update(token).digest("hex");
    const reset = await one(`SELECT * FROM password_reset_tokens WHERE token_hash=? AND used_at IS NULL AND expires_at>NOW()`, [hash]);
    if (!reset) return res.status(400).json({ error: "This reset link has expired or has already been used." });
    await rows(`UPDATE users SET password_hash=? WHERE id=?`, [await bcrypt.hash(password, 12), reset.user_id]);
    await rows(`UPDATE password_reset_tokens SET used_at=NOW() WHERE id=?`, [reset.id]);
    ok(res, true);
  } catch (e) { next(e); }
});
app.get("/api/account/orders", auth, async (req, res, next) => {
  try {
    ok(
      res,
      await rows(
        `SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC`,
        [req.session.user.id],
      ),
    );
  } catch (e) {
    next(e);
  }
});
app.get("/api/checkout/methods", async (req, res, next) => {
  try {
    ok(
      res,
      await rows(
        `SELECT code,name,instructions,config_json,is_default FROM checkout_methods WHERE is_enabled=1 ORDER BY is_default DESC,sort_order,name`,
      ),
    );
  } catch (e) {
    next(e);
  }
});
app.post("/api/orders", limit, async (req, res, next) => {
  const c = await pool.getConnection();
  try {
    const items = Array.isArray(req.body.items) ? req.body.items : [],
      method = await one(
        `SELECT * FROM checkout_methods WHERE code=? AND is_enabled=1`,
        [req.body.checkout_method],
      );
    if (!items.length || !method)
      return res
        .status(422)
        .json({ error: "Your cart or checkout method is invalid." });
    await c.beginTransaction();
    let subtotal = 0,
      personalisationTotal = 0,
      verified = [];
    for (const item of items) {
      const [[v]] = await c.execute(
        `SELECT v.*,p.name,p.id product_id,p.status,p.price,p.allow_personalisation,p.personalisation_fee FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.id=? FOR UPDATE`,
        [+item.variant_id || 0],
      );
      const qty = Math.max(1, Math.min(+item.quantity || 1, 50));
      if (!v || v.status !== "active" || !v.is_active || v.stock < qty)
        throw httpError(409, `${v ? `${v.name}${[v.size, v.colour].some(Boolean) ? ` (${[v.size, v.colour].filter(Boolean).join(" / ")})` : ""}` : "An item"} is unavailable in the selected quantity.`);
      const price = +v.price_adjustment + +v.price;
      // Personalisation is only charged when the product allows it, at the stored price.
      const personalisation = v.allow_personalisation ? String(item.personalisation || "").trim().slice(0, 255) : "";
      const personalisationFee = personalisation ? +v.personalisation_fee : 0;
      subtotal += price * qty;
      personalisationTotal += personalisationFee * qty;
      verified.push({ ...v, quantity: qty, price, personalisation, personalisationFee });
      await c.execute(`UPDATE product_variants SET stock=stock-? WHERE id=?`, [qty, v.id]);
    }
    for (const productId of new Set(verified.map((v) => v.product_id))) await syncProductStock(c, productId);
    const num =
      "UK-" +
      new Date().toISOString().slice(2, 10).replaceAll("-", "") +
      "-" +
      nanoid(6).toUpperCase();
    // Delivery and discount are priced here, never taken from the browser.
    const deliveryMethod = String(req.body.delivery_method || "").trim();
    const zone = +req.body.delivery_zone_id ? await one(`SELECT * FROM delivery_zones WHERE id=? AND is_active=1`, [+req.body.delivery_zone_id]) : null;
    const collecting = /pickup|collect/i.test(deliveryMethod);
    let deliveryFee = collecting || !zone ? 0 : zone.free_over !== null && subtotal >= +zone.free_over ? 0 : +zone.fee;
    const { coupon, discount, freeDelivery } = await applyCoupon(req.body.coupon_code, subtotal, verified.reduce((sum, v) => sum + v.quantity, 0));
    if (freeDelivery) deliveryFee = 0;
    const total = Math.max(0, subtotal + personalisationTotal + deliveryFee - discount);
    const pickupLocation = collecting ? String(req.body.pickup_location || "").trim().slice(0, 160) : "";
    const [o] = await c.execute(
      `INSERT INTO orders(order_number,user_id,customer_name,school_name,email,phone,delivery_method,delivery_address,county,town,pickup_location,checkout_method,subtotal,discount,coupon_code,personalisation_total,delivery_fee,total,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        num,
        req.session.user?.id || null,
        String(req.body.name || "").trim(),
        String(req.body.school_name || "").trim().slice(0, 160) || null,
        String(req.body.email || "")
          .trim()
          .toLowerCase(),
        String(req.body.phone || "").trim(),
        deliveryMethod,
        String(req.body.address || "").trim(),
        String(req.body.county || "").trim().slice(0, 80) || null,
        String(req.body.town || "").trim().slice(0, 120) || null,
        pickupLocation || null,
        method.code,
        subtotal,
        discount,
        coupon?.code || null,
        personalisationTotal,
        deliveryFee,
        total,
        String(req.body.notes || "").trim(),
      ],
    );
    if (coupon) await c.execute(`UPDATE coupons SET used_count=used_count+1 WHERE id=?`, [coupon.id]);
    for (const v of verified) {
      await c.execute(
        `INSERT INTO order_items(order_id,product_id,variant_id,product_name,sku,size,colour,personalisation,personalisation_fee,quantity,unit_price,line_total) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          o.insertId,
          v.product_id,
          v.id,
          v.name,
          v.sku,
          v.size,
          v.colour,
          v.personalisation || null,
          v.personalisationFee,
          v.quantity,
          v.price,
          (v.price + v.personalisationFee) * v.quantity,
        ],
      );
      await c.execute(
        `INSERT INTO stock_movements(variant_id,product_id,change_qty,reason,reference) VALUES(?,?,?,'order',?)`,
        [v.id, v.product_id, -v.quantity, num],
      );
    }
    await c.commit();
    notifyNewOrder(num).catch((error) => console.error("Order notification failed", error));
    ok(res, { order_number: num, checkout_method: method, total, delivery_fee: deliveryFee, discount });
  } catch (e) {
    await c.rollback();
    next(e);
  } finally {
    c.release();
  }
});
/* ---------- Schools, packages, reviews, wishlist, coupons and customer services ---------- */
const schoolProductQuery = `SELECT p.*,i.image_path,(SELECT GROUP_CONCAT(image_path ORDER BY sort_order,id SEPARATOR '|') FROM product_images WHERE product_id=p.id) image_paths,(SELECT GROUP_CONCAT(DISTINCT size ORDER BY size SEPARATOR ',') FROM product_variants WHERE product_id=p.id AND is_active=1 AND stock>0) size_list,c.name category_name,c.slug category_slug,s.name school_name FROM products p LEFT JOIN product_images i ON i.id=(SELECT MIN(id) FROM product_images WHERE product_id=p.id) LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN schools s ON s.id=p.school_id`;

app.get("/api/schools", async (req, res, next) => {
  try {
    res.set("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
    const q = String(req.query.q || "").trim(),
      location = String(req.query.location || ""),
      type = String(req.query.type || "");
    const where = ["s.is_active=1"], params = [];
    if (q) { where.push("(s.name LIKE ? OR s.location LIKE ?)"); params.push(`%${q}%`, `%${q}%`); }
    if (location) { where.push("s.location=?"); params.push(location); }
    if (type) { where.push("s.school_type=?"); params.push(type); }
    const schools = await rows(`SELECT s.*,(SELECT COUNT(*) FROM products p WHERE p.school_id=s.id AND p.status='active') product_count FROM schools s WHERE ${where.join(" AND ")} ORDER BY s.is_featured DESC,s.name LIMIT 300`, params);
    ok(res, {
      schools,
      locations: (await rows(`SELECT DISTINCT location FROM schools WHERE is_active=1 AND location IS NOT NULL AND location<>'' ORDER BY location`)).map((row) => row.location),
      types: (await rows(`SELECT DISTINCT school_type FROM schools WHERE is_active=1 AND school_type IS NOT NULL AND school_type<>'' ORDER BY school_type`)).map((row) => row.school_type),
    });
  } catch (e) { next(e); }
});

app.get("/api/schools/:slug", async (req, res, next) => {
  try {
    res.set("Cache-Control", "public, max-age=180, stale-while-revalidate=600");
    const school = await one(`SELECT * FROM schools WHERE slug=? AND is_active=1`, [req.params.slug]);
    if (!school) return res.status(404).json({ error: "School not found" });
    const [products, packages] = await Promise.all([
      rows(`${schoolProductQuery} WHERE p.status='active' AND p.school_id=? ORDER BY c.sort_order,c.name,p.name LIMIT 300`, [school.id]),
      rows(`SELECT * FROM uniform_packages WHERE is_active=1 AND school_id=? ORDER BY name`, [school.id]),
    ]);
    ok(res, { school, products, packages });
  } catch (e) { next(e); }
});

app.get("/api/packages", async (req, res, next) => {
  try {
    res.set("Cache-Control", "public, max-age=180");
    ok(res, await rows(`SELECT k.*,s.name school_name,s.slug school_slug,(SELECT COUNT(*) FROM uniform_package_items WHERE package_id=k.id) item_count FROM uniform_packages k LEFT JOIN schools s ON s.id=k.school_id WHERE k.is_active=1 ORDER BY k.name LIMIT 100`));
  } catch (e) { next(e); }
});

app.get("/api/packages/:slug", async (req, res, next) => {
  try {
    const pack = await one(`SELECT k.*,s.name school_name,s.slug school_slug FROM uniform_packages k LEFT JOIN schools s ON s.id=k.school_id WHERE k.slug=? AND k.is_active=1`, [req.params.slug]);
    if (!pack) return res.status(404).json({ error: "Package not found" });
    pack.items = await rows(`SELECT pi.quantity,p.id,p.name,p.slug,p.price,i.image_path FROM uniform_package_items pi JOIN products p ON p.id=pi.product_id LEFT JOIN product_images i ON i.id=(SELECT MIN(id) FROM product_images WHERE product_id=p.id) WHERE pi.package_id=? AND p.status='active' ORDER BY pi.sort_order,p.name`, [pack.id]);
    for (const item of pack.items)
      item.variants = await rows(`SELECT id,size,colour,stock,price_adjustment FROM product_variants WHERE product_id=? AND is_active=1 ORDER BY size,colour`, [item.id]);
    ok(res, pack);
  } catch (e) { next(e); }
});

const refreshProductRating = (productId) =>
  rows(`UPDATE products SET rating_average=COALESCE((SELECT ROUND(AVG(rating),2) FROM product_reviews WHERE product_id=? AND status='published'),0),rating_count=(SELECT COUNT(*) FROM product_reviews WHERE product_id=? AND status='published') WHERE id=?`, [productId, productId, productId]);

app.get("/api/products/:slug/reviews", async (req, res, next) => {
  try {
    const product = await one(`SELECT id FROM products WHERE slug=?`, [req.params.slug]);
    if (!product) return res.status(404).json({ error: "Product not found" });
    ok(res, await rows(`SELECT id,customer_name,rating,title,body,is_verified,created_at FROM product_reviews WHERE product_id=? AND status='published' ORDER BY created_at DESC LIMIT 50`, [product.id]));
  } catch (e) { next(e); }
});

app.post("/api/products/:slug/reviews", auth, limit, async (req, res, next) => {
  try {
    const product = await one(`SELECT id,name FROM products WHERE slug=? AND status='active'`, [req.params.slug]);
    if (!product) return res.status(404).json({ error: "Product not found" });
    const rating = Math.max(1, Math.min(5, Math.round(+req.body.rating || 0)));
    if (!rating) return res.status(422).json({ error: "Choose a rating from 1 to 5." });
    const purchase = await one(`SELECT o.id FROM orders o JOIN order_items oi ON oi.order_id=o.id WHERE o.user_id=? AND oi.product_id=? ORDER BY o.id DESC LIMIT 1`, [req.session.user.id, product.id]);
    const existing = await one(`SELECT id FROM product_reviews WHERE product_id=? AND user_id=?`, [product.id, req.session.user.id]);
    if (existing) return res.status(409).json({ error: "You have already reviewed this product." });
    await rows(`INSERT INTO product_reviews(product_id,user_id,order_id,customer_name,rating,title,body,is_verified,status) VALUES(?,?,?,?,?,?,?,?, 'pending')`, [
      product.id, req.session.user.id, purchase?.id || null, req.session.user.name,
      rating, String(req.body.title || "").slice(0, 160) || null, String(req.body.body || "").slice(0, 2000) || null, purchase ? 1 : 0,
    ]);
    ok(res, { message: "Thank you. Your review will appear once our team has checked it." });
  } catch (e) { next(e); }
});

app.get("/api/wishlist", auth, async (req, res, next) => {
  try {
    ok(res, await rows(`${schoolProductQuery} JOIN wishlists w ON w.product_id=p.id AND w.user_id=? WHERE p.status='active' ORDER BY w.created_at DESC`, [req.session.user.id]));
  } catch (e) { next(e); }
});

app.post("/api/wishlist", auth, async (req, res, next) => {
  try {
    const product = await one(`SELECT id FROM products WHERE id=? AND status='active'`, [+req.body.product_id || 0]);
    if (!product) return res.status(404).json({ error: "Product not found" });
    await rows(`INSERT IGNORE INTO wishlists(user_id,product_id) VALUES(?,?)`, [req.session.user.id, product.id]);
    ok(res, { saved: true });
  } catch (e) { next(e); }
});

app.delete("/api/wishlist/:productId", auth, async (req, res, next) => {
  try {
    await rows(`DELETE FROM wishlists WHERE user_id=? AND product_id=?`, [req.session.user.id, +req.params.productId || 0]);
    ok(res, { saved: false });
  } catch (e) { next(e); }
});

// A coupon is always priced on the server; the browser only sends the code.
const applyCoupon = async (code, subtotal, quantity) => {
  const clean = String(code || "").trim().toUpperCase();
  if (!clean) return { coupon: null, discount: 0, freeDelivery: false };
  const coupon = await one(`SELECT * FROM coupons WHERE code=? AND is_active=1 AND (starts_at IS NULL OR starts_at<=NOW()) AND (ends_at IS NULL OR ends_at>=NOW())`, [clean]);
  if (!coupon) throw httpError(422, "That coupon code is not valid.");
  if (coupon.usage_limit !== null && coupon.used_count >= coupon.usage_limit) throw httpError(422, "That coupon has already been fully used.");
  if (subtotal < +coupon.min_subtotal) throw httpError(422, `This coupon needs a subtotal of at least KES ${Number(coupon.min_subtotal).toLocaleString("en-KE")}.`);
  if (coupon.min_quantity && quantity < coupon.min_quantity) throw httpError(422, `This coupon needs at least ${coupon.min_quantity} items.`);
  const discount = coupon.discount_type === "percent" ? Math.round(subtotal * (+coupon.value / 100) * 100) / 100
    : coupon.discount_type === "fixed" ? Math.min(subtotal, +coupon.value) : 0;
  return { coupon, discount, freeDelivery: coupon.discount_type === "free_delivery" };
};

app.post("/api/coupons/validate", limit, async (req, res, next) => {
  try {
    const subtotal = Math.max(0, +req.body.subtotal || 0), quantity = Math.max(0, +req.body.quantity || 0);
    const { coupon, discount, freeDelivery } = await applyCoupon(req.body.code, subtotal, quantity);
    ok(res, { code: coupon.code, description: coupon.description, discount, free_delivery: freeDelivery });
  } catch (e) { next(e); }
});

app.get("/api/delivery/options", async (req, res, next) => {
  try {
    res.set("Cache-Control", "public, max-age=300");
    const [zones, pickups] = await Promise.all([
      rows(`SELECT id,name,county,towns,fee,free_over,lead_time FROM delivery_zones WHERE is_active=1 ORDER BY sort_order,name`),
      rows(`SELECT id,name,address,county,phone,opening_hours FROM pickup_locations WHERE is_active=1 ORDER BY sort_order,name`),
    ]);
    ok(res, { zones, pickups });
  } catch (e) { next(e); }
});

// Order tracking is public, so it needs the order number together with the phone
// number or email the order was placed with.
app.post("/api/orders/track", limit, async (req, res, next) => {
  try {
    const number = String(req.body.order_number || "").trim().toUpperCase();
    const contact = String(req.body.contact || "").trim().toLowerCase();
    if (!number || !contact) return res.status(422).json({ error: "Enter the order number and the phone number or email used." });
    const digits = contact.replace(/\D/g, "");
    const order = await one(`SELECT id,order_number,status,payment_status,delivery_method,county,town,pickup_location,total,tracking_note,created_at,updated_at FROM orders WHERE order_number=? AND (LOWER(email)=? OR REPLACE(REPLACE(phone,' ',''),'+','') LIKE ?)`, [number, contact, `%${digits.slice(-9) || "~"}`]);
    if (!order) return res.status(404).json({ error: "We could not find that order. Check the number and contact details." });
    order.items = await rows(`SELECT product_name,size,colour,quantity,line_total FROM order_items WHERE order_id=?`, [order.id]);
    delete order.id;
    ok(res, order);
  } catch (e) { next(e); }
});

app.post("/api/newsletter", limit, async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(422).json({ error: "Enter a valid email address." });
    await rows(`INSERT INTO newsletter_subscribers(email,name,source) VALUES(?,?,?) ON DUPLICATE KEY UPDATE is_active=1`, [email, String(req.body.name || "").slice(0, 120) || null, String(req.body.source || "website").slice(0, 60)]);
    ok(res, { message: "You are subscribed. Watch out for new stock and term offers." });
  } catch (e) { next(e); }
});

app.post("/api/contact", limit, async (req, res, next) => {
  try {
    const name = String(req.body.name || "").trim(), email = String(req.body.email || "").trim().toLowerCase(), message = String(req.body.message || "").trim();
    if (!name || !email || !message) return res.status(422).json({ error: "Name, email and message are required." });
    await rows(`INSERT INTO contact_messages(name,email,phone,subject,message) VALUES(?,?,?,?,?)`, [name, email, String(req.body.phone || "").slice(0, 40) || null, String(req.body.subject || "").slice(0, 190) || null, message]);
    if (process.env.ADMIN_EMAIL)
      sendEmail({ to: process.env.ADMIN_EMAIL, subject: `New website enquiry from ${name}`, html: `<p><b>${name}</b> (${email}) wrote:</p><p>${message.replace(/</g, "&lt;")}</p>` }).catch(console.error);
    ok(res, { message: "Thank you. Our team will reply shortly." });
  } catch (e) { next(e); }
});

app.post("/api/quotes", limit, upload.single("attachment"), async (req, res, next) => {
  try {
    const body = cleanInput(req.body);
    const required = ["organisation", "contact_person", "phone", "email"];
    if (required.some((field) => !String(body[field] || "").trim()))
      return res.status(422).json({ error: "Organisation, contact person, phone and email are required." });
    const reference = "QT-" + new Date().toISOString().slice(2, 10).replaceAll("-", "") + "-" + nanoid(5).toUpperCase();
    await rows(`INSERT INTO quote_requests(reference,organisation,organisation_type,contact_person,phone,email,uniform_type,quantity,branding,preferred_colours,delivery_date,instructions,attachment_path) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
      reference, String(body.organisation).slice(0, 190), String(body.organisation_type || "").slice(0, 80) || null,
      String(body.contact_person).slice(0, 160), String(body.phone).slice(0, 40), String(body.email).toLowerCase().slice(0, 190),
      String(body.uniform_type || "").slice(0, 190) || null, Number.parseInt(body.quantity, 10) || null,
      String(body.branding || "").slice(0, 2000) || null, String(body.preferred_colours || "").slice(0, 190) || null,
      /^\d{4}-\d{2}-\d{2}$/.test(String(body.delivery_date || "")) ? body.delivery_date : null,
      String(body.instructions || "").slice(0, 2000) || null,
      req.file ? `/uploads/${req.file.filename}` : null,
    ]);
    if (process.env.ADMIN_EMAIL)
      sendEmail({ to: process.env.ADMIN_EMAIL, subject: `New bulk uniform quotation ${reference}`, html: `<p>${String(body.organisation)} requested a quotation for ${Number.parseInt(body.quantity, 10) || "an unspecified number of"} items.</p><p>Contact: ${String(body.contact_person)} · ${String(body.phone)} · ${String(body.email)}</p>` }).catch(console.error);
    ok(res, { reference, message: "Your quotation request has been received." });
  } catch (e) { next(e); }
});

app.post("/api/restock-alerts", limit, async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const variant = await one(`SELECT id FROM product_variants WHERE id=?`, [+req.body.variant_id || 0]);
    if (!variant || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(422).json({ error: "Enter a valid email address for an available option." });
    await rows(`INSERT INTO restock_alerts(variant_id,email) VALUES(?,?) ON DUPLICATE KEY UPDATE notified_at=NULL`, [variant.id, email]);
    ok(res, { message: "We will email you as soon as that size is back in stock." });
  } catch (e) { next(e); }
});

/* ---------- Customer account ---------- */
app.patch("/api/account/profile", auth, async (req, res, next) => {
  try {
    const name = String(req.body.name || "").trim();
    if (name.length < 2) return res.status(422).json({ error: "Enter your full name." });
    await rows(`UPDATE users SET name=?,phone=? WHERE id=?`, [name.slice(0, 120), String(req.body.phone || "").slice(0, 40) || null, req.session.user.id]);
    req.session.user.name = name;
    ok(res, { message: "Profile updated." });
  } catch (e) { next(e); }
});

app.post("/api/account/password", auth, limit, async (req, res, next) => {
  try {
    const user = await one(`SELECT password_hash FROM users WHERE id=?`, [req.session.user.id]);
    if (!user || !(await bcrypt.compare(String(req.body.current_password || ""), user.password_hash)))
      return res.status(401).json({ error: "Your current password is not correct." });
    const password = String(req.body.password || "");
    if (password.length < 8) return res.status(422).json({ error: "Use at least 8 characters for the new password." });
    await rows(`UPDATE users SET password_hash=? WHERE id=?`, [await bcrypt.hash(password, 12), req.session.user.id]);
    ok(res, { message: "Password changed." });
  } catch (e) { next(e); }
});

app.get("/api/account/children", auth, async (req, res, next) => {
  try {
    ok(res, await rows(`SELECT c.*,s.name school_name,s.slug school_slug FROM child_profiles c LEFT JOIN schools s ON s.id=c.school_id WHERE c.user_id=? ORDER BY c.name`, [req.session.user.id]));
  } catch (e) { next(e); }
});

app.post("/api/account/children", auth, async (req, res, next) => {
  try {
    const name = String(req.body.name || "").trim();
    if (!name) return res.status(422).json({ error: "Enter the child's name." });
    await rows(`INSERT INTO child_profiles(user_id,name,school_id,grade,gender,clothing_size,shoe_size,notes) VALUES(?,?,?,?,?,?,?,?)`, [
      req.session.user.id, name.slice(0, 120), +req.body.school_id || null,
      String(req.body.grade || "").slice(0, 60) || null, String(req.body.gender || "").slice(0, 30) || null,
      String(req.body.clothing_size || "").slice(0, 60) || null, String(req.body.shoe_size || "").slice(0, 30) || null,
      String(req.body.notes || "").slice(0, 255) || null,
    ]);
    ok(res, { message: "Child profile saved." });
  } catch (e) { next(e); }
});

app.delete("/api/account/children/:id", auth, async (req, res, next) => {
  try {
    await rows(`DELETE FROM child_profiles WHERE id=? AND user_id=?`, [+req.params.id || 0, req.session.user.id]);
    ok(res, { message: "Child profile removed." });
  } catch (e) { next(e); }
});

app.get("/api/account/orders/:number", auth, async (req, res, next) => {
  try {
    const order = await one(`SELECT * FROM orders WHERE order_number=? AND user_id=?`, [String(req.params.number).toUpperCase(), req.session.user.id]);
    if (!order) return res.status(404).json({ error: "Order not found" });
    order.items = await rows(`SELECT oi.*,p.slug FROM order_items oi LEFT JOIN products p ON p.id=oi.product_id WHERE oi.order_id=?`, [order.id]);
    ok(res, order);
  } catch (e) { next(e); }
});

app.get("/api/account/returns", auth, async (req, res, next) => {
  try {
    ok(res, await rows(`SELECT r.*,o.order_number FROM return_requests r JOIN orders o ON o.id=r.order_id WHERE r.user_id=? ORDER BY r.created_at DESC`, [req.session.user.id]));
  } catch (e) { next(e); }
});

app.post("/api/account/returns", auth, limit, upload.single("image"), async (req, res, next) => {
  try {
    const body = cleanInput(req.body);
    const order = await one(`SELECT id FROM orders WHERE order_number=? AND user_id=?`, [String(body.order_number || "").toUpperCase(), req.session.user.id]);
    if (!order) return res.status(404).json({ error: "We could not find that order on your account." });
    const reason = String(body.reason || "").trim();
    if (!reason) return res.status(422).json({ error: "Tell us why the item is being returned." });
    const item = body.order_item_id ? await one(`SELECT id FROM order_items WHERE id=? AND order_id=?`, [+body.order_item_id || 0, order.id]) : null;
    const reference = "RX-" + new Date().toISOString().slice(2, 10).replaceAll("-", "") + "-" + nanoid(5).toUpperCase();
    await rows(`INSERT INTO return_requests(reference,order_id,order_item_id,user_id,request_type,reason,preferred_size,item_condition,details,image_path) VALUES(?,?,?,?,?,?,?,?,?,?)`, [
      reference, order.id, item?.id || null, req.session.user.id,
      body.request_type === "return" ? "return" : "exchange", reason.slice(0, 190),
      String(body.preferred_size || "").slice(0, 80) || null, String(body.item_condition || "").slice(0, 120) || null,
      String(body.details || "").slice(0, 2000) || null, req.file ? `/uploads/${req.file.filename}` : null,
    ]);
    if (process.env.ADMIN_EMAIL)
      sendEmail({ to: process.env.ADMIN_EMAIL, subject: `Return request ${reference}`, html: `<p>A customer requested a ${body.request_type === "return" ? "return" : "exchange"}.</p><p>Reason: ${reason.replace(/</g, "&lt;")}</p>` }).catch(console.error);
    ok(res, { reference, message: "Your request has been sent. Our team will review it and reply." });
  } catch (e) { next(e); }
});

app.get("/api/admin/dashboard", staff, async (req, res, next) => {
  try {
    const stats = await one(
        `SELECT (SELECT COALESCE(SUM(total),0) FROM orders WHERE payment_status='paid') total_sales,(SELECT COALESCE(SUM(total),0) FROM orders WHERE payment_status='paid' AND DATE(created_at)=CURDATE()) today_sales,(SELECT COUNT(*) FROM orders) total_orders,(SELECT COUNT(*) FROM orders WHERE status='pending_payment') pending_orders,(SELECT COUNT(*) FROM orders WHERE payment_status='paid') paid_orders,(SELECT COUNT(*) FROM orders WHERE status IN('ready_dispatch','dispatched','ready_pickup')) awaiting_delivery,(SELECT COUNT(*) FROM orders WHERE status='completed') completed_orders,(SELECT COUNT(*) FROM orders WHERE status='cancelled') cancelled_orders,(SELECT COUNT(*) FROM users WHERE role='customer') customers,(SELECT COUNT(*) FROM products WHERE status='active') products,(SELECT COUNT(*) FROM product_variants v JOIN products p ON p.id=v.product_id WHERE p.status='active' AND v.is_active=1 AND v.stock<=v.low_stock_level AND v.stock>0) low_stock,(SELECT COUNT(*) FROM product_variants v JOIN products p ON p.id=v.product_id WHERE p.status='active' AND v.is_active=1 AND v.stock=0) out_of_stock,(SELECT COUNT(*) FROM quote_requests WHERE status='new') new_quotes,(SELECT COUNT(*) FROM return_requests WHERE status='requested') open_returns,(SELECT COUNT(*) FROM product_reviews WHERE status='pending') pending_reviews,(SELECT COUNT(*) FROM contact_messages WHERE status='new') new_messages`,
      ),
      recent = await rows(
        `SELECT * FROM orders ORDER BY created_at DESC LIMIT 10`,
      ),
      sales = await rows(
        `SELECT DATE(created_at) day,SUM(total) total FROM orders WHERE payment_status='paid' AND created_at>=DATE_SUB(CURDATE(),INTERVAL 13 DAY) GROUP BY DATE(created_at) ORDER BY day`,
      );
    const [weekly, monthly, topProducts, topSchools, topCategories, payments] = await Promise.all([
      rows(`SELECT YEARWEEK(created_at,3) period,MIN(DATE(created_at)) day,SUM(total) total FROM orders WHERE payment_status='paid' AND created_at>=DATE_SUB(CURDATE(),INTERVAL 12 WEEK) GROUP BY period ORDER BY period`),
      rows(`SELECT DATE_FORMAT(created_at,'%Y-%m') period,SUM(total) total FROM orders WHERE payment_status='paid' AND created_at>=DATE_SUB(CURDATE(),INTERVAL 12 MONTH) GROUP BY period ORDER BY period`),
      rows(`SELECT oi.product_name,SUM(oi.quantity) units,SUM(oi.line_total) revenue FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.payment_status='paid' GROUP BY oi.product_name ORDER BY units DESC LIMIT 8`),
      rows(`SELECT s.name,COUNT(DISTINCT o.id) orders,SUM(oi.line_total) revenue FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN products p ON p.id=oi.product_id JOIN schools s ON s.id=p.school_id WHERE o.payment_status='paid' GROUP BY s.id ORDER BY revenue DESC LIMIT 8`),
      rows(`SELECT c.name,SUM(oi.quantity) units,SUM(oi.line_total) revenue FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN products p ON p.id=oi.product_id JOIN categories c ON c.id=p.category_id WHERE o.payment_status='paid' GROUP BY c.id ORDER BY revenue DESC LIMIT 8`),
      rows(`SELECT checkout_method,COUNT(*) orders,SUM(total) total FROM orders GROUP BY checkout_method ORDER BY orders DESC`),
    ]);
    ok(res, { stats, recent, sales, weekly, monthly, topProducts, topSchools, topCategories, payments });
  } catch (e) {
    next(e);
  }
});
app.get("/api/admin/products", staff, async (req, res, next) => {
  try {
    const paged=String(req.query.paged||"")==="1",page=Math.max(1,Number.parseInt(req.query.page,10)||1),perPage=25;
    const q=String(req.query.q||"").trim(),category=String(req.query.category||"").trim(),status=String(req.query.status||"").trim();
    const where=[],params=[];
    if(q){where.push("(p.name LIKE ? OR p.short_description LIKE ? OR c.name LIKE ? OR s.name LIKE ?)");params.push(...Array(4).fill(`%${q}%`));}
    if(category){where.push("c.slug=?");params.push(category);}
    if(["draft","active","archived"].includes(status)){where.push("p.status=?");params.push(status);}
    const clause=where.length?`WHERE ${where.join(" AND ")}`:"";
    if(paged){const offset=(page-1)*perPage;const [count,items]=await Promise.all([one(`SELECT COUNT(*) total FROM products p LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN schools s ON s.id=p.school_id ${clause}`,params),rows(`SELECT p.*,c.name category_name,s.name school_name,(SELECT image_path FROM product_images WHERE product_id=p.id ORDER BY sort_order,id LIMIT 1) image_path FROM products p LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN schools s ON s.id=p.school_id ${clause} ORDER BY p.updated_at DESC LIMIT ${perPage} OFFSET ${offset}`,params)]);return ok(res,{items,total:Number(count.total),page,per_page:perPage,pages:Math.max(1,Math.ceil(Number(count.total)/perPage))});}
    ok(
      res,
      await rows(
        `SELECT p.*,c.name category_name,s.name school_name,(SELECT image_path FROM product_images WHERE product_id=p.id ORDER BY sort_order,id LIMIT 1) image_path FROM products p LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN schools s ON s.id=p.school_id ORDER BY p.updated_at DESC`,
      ),
    );
  } catch (e) {
    next(e);
  }
});
app.get("/api/admin/products/:id", staff, async (req, res, next) => {
  try {
    const product = await one(`SELECT * FROM products WHERE id=?`, [+req.params.id]);
    if (!product) return res.status(404).json({ error: "Product not found." });
    product.images = await rows(`SELECT * FROM product_images WHERE product_id=? ORDER BY sort_order,id`, [product.id]);
    product.variants = await rows(`SELECT id,size,colour,sku,stock,low_stock_level,price_adjustment FROM product_variants WHERE product_id=? AND is_active=1 ORDER BY size,colour`, [product.id]);
    ok(res, product);
  } catch (e) { next(e); }
});
app.get("/api/admin/categories", staff, async (req, res, next) => {
  try { ok(res, await rows(`SELECT * FROM categories ORDER BY sort_order,name`)); } catch (e) { next(e); }
});
app.post("/api/admin/categories", staff, async (req, res, next) => {
  try {
    const b = req.body, name = String(b.name || "");
    if (name.length < 2) return res.status(422).json({ error: "Enter a category name." });
    const result = await rows(`INSERT INTO categories(name,slug,description,seo_title,seo_description,is_active,sort_order) VALUES(?,?,?,?,?,?,?)`, [name, slugify(b.slug || name), b.description || null, b.seo_title || null, b.seo_description || null, b.is_active === false ? 0 : 1, +b.sort_order || 0]);
    ok(res, { id: result.insertId });
  } catch (e) { next(e); }
});
app.patch("/api/admin/categories/:id", staff, async (req, res, next) => {
  try { const b=req.body; if(String(b.name||"").trim().length<2)return res.status(422).json({error:"Enter a category name."}); await rows(`UPDATE categories SET name=?,slug=?,description=?,seo_title=?,seo_description=?,is_active=?,sort_order=? WHERE id=?`, [b.name,slugify(b.slug||b.name),b.description||null,b.seo_title||null,b.seo_description||null,b.is_active?1:0,+b.sort_order||0,+req.params.id]); ok(res,true); } catch(e){next(e);}
});
app.post("/api/admin/categories/:id/image", staff, upload.single("image"), async (req,res,next)=>{
  try{if(!req.file)return res.status(422).json({error:"Choose a JPG, PNG, WebP or AVIF image under 2 MB."});const category=await one("SELECT image_path FROM categories WHERE id=?",[+req.params.id]);if(!category)return res.status(404).json({error:"Category not found."});const imagePath=`/uploads/${req.file.filename}`;await rows("UPDATE categories SET image_path=? WHERE id=?",[imagePath,+req.params.id]);await removeUploadedFile(category.image_path);ok(res,{image_path:imagePath});}catch(error){next(error);}
});
app.delete("/api/admin/categories/:id/image",staff,async(req,res,next)=>{
  try{const category=await one("SELECT image_path FROM categories WHERE id=?",[+req.params.id]);if(!category)return res.status(404).json({error:"Category not found."});await rows("UPDATE categories SET image_path=NULL WHERE id=?",[+req.params.id]);await removeUploadedFile(category.image_path);ok(res,true);}catch(error){next(error);}
});
app.get("/api/admin/schools", staff, async (req, res, next) => {
  try { ok(res, await rows(`SELECT * FROM schools ORDER BY name`)); } catch (e) { next(e); }
});
app.post("/api/admin/schools", staff, async (req, res, next) => {
  try {
    const b=req.body, name=String(b.name||"");
    if(name.length<2)return res.status(422).json({error:"Enter a school name."});
    const result=await rows(`INSERT INTO schools(name,slug,location,school_type,description,uniform_requirements,announcement,contact_person,contact_phone,is_featured,is_active) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,[name,slugify(b.slug||name),b.location||null,b.school_type||null,b.description||null,b.uniform_requirements||null,b.announcement||null,b.contact_person||null,b.contact_phone||null,b.is_featured?1:0,b.is_active===false?0:1]);
    ok(res,{id:result.insertId});
  }catch(e){next(e);}
});
app.patch("/api/admin/schools/:id", staff, async (req,res,next)=>{
  try{const b=req.body;await rows(`UPDATE schools SET name=?,slug=?,location=?,school_type=?,description=?,uniform_requirements=?,announcement=?,contact_person=?,contact_phone=?,is_featured=?,is_active=? WHERE id=?`,[b.name,slugify(b.slug||b.name),b.location||null,b.school_type||null,b.description||null,b.uniform_requirements||null,b.announcement||null,b.contact_person||null,b.contact_phone||null,b.is_featured?1:0,b.is_active?1:0,+req.params.id]);ok(res,true);}catch(e){next(e);}
});
app.post("/api/admin/products", staff, async (req, res, next) => {
  try {
    const b = req.body,
      r = await rows(
        `INSERT INTO products(category_id,school_id,name,slug,sku,brand,product_type,gender,age_group,material,google_product_category,source_url,short_description,description,price,compare_price,stock,status,is_featured,is_new,seo_title,seo_description) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          b.category_id || null,
          b.school_id || null,
          b.name,
          slugify(b.slug || b.name),
          b.sku || `UK-${nanoid(10).toUpperCase()}`,
          b.brand || null,
          b.product_type || null,
          b.gender || null,
          b.age_group || null,
          b.material || null,
          b.google_product_category || null,
          b.source_url || null,
          b.short_description || null,
          b.description || null,
          +b.price || 0,
          +b.compare_price || null,
          0,
          b.status || "draft",
          b.is_featured ? 1 : 0,
          b.is_new ? 1 : 0,
          b.seo_title || null,
          b.seo_description || null,
        ],
      );
    ok(res, { id: r.insertId });
  } catch (e) {
    next(e);
  }
});
app.patch("/api/admin/products/:id", staff, async (req, res, next) => {
  try {
    const b = req.body;
    if (String(b.name || "").trim().length < 2) return res.status(422).json({ error: "A product name is required." });
    await rows(`UPDATE products SET category_id=?,school_id=?,name=?,slug=?,brand=?,product_type=?,gender=?,age_group=?,material=?,google_product_category=?,source_url=?,short_description=?,description=?,price=?,compare_price=?,status=?,is_featured=?,is_new=?,seo_title=?,seo_description=? WHERE id=?`, [b.category_id||null,b.school_id||null,b.name,slugify(b.slug||b.name),b.brand||null,b.product_type||null,b.gender||null,b.age_group||null,b.material||null,b.google_product_category||null,b.source_url||null,b.short_description||null,b.description||null,+b.price||0,+b.compare_price||null,b.status||"draft",b.is_featured?1:0,b.is_new?1:0,b.seo_title||null,b.seo_description||null,+req.params.id]);
    ok(res, true);
  } catch (e) { next(e); }
});
app.post(
  "/api/admin/products/:id/images",
  staff,
  upload.array("images", 16),
  async (req, res, next) => {
    try {
      for (const [i, f] of req.files.entries())
        await rows(
          `INSERT INTO product_images(product_id,image_path,alt_text,sort_order) VALUES(?,?,?,?)`,
          [req.params.id, `/uploads/${f.filename}`, req.body.alt_text || "", i],
        );
      ok(res, true);
    } catch (e) {
      next(e);
    }
  },
);
app.delete("/api/admin/products/:id/images/:imageId", staff, async (req,res,next)=>{
  try{const image=await one("SELECT image_path FROM product_images WHERE id=? AND product_id=?",[+req.params.imageId,+req.params.id]);if(!image)return res.status(404).json({error:"Product image not found."});await rows("DELETE FROM product_images WHERE id=? AND product_id=?",[+req.params.imageId,+req.params.id]);await removeUploadedFile(image.image_path);ok(res,true);}catch(error){next(error);}
});
const optionStock = (value) => Math.max(0, Math.floor(+value || 0));
app.post("/api/admin/products/:id/variants", staff, async (req, res, next) => {
  const c = await pool.getConnection();
  try {
    const b = req.body, productId = +req.params.id;
    const variants = Array.isArray(b.variants) ? b.variants : [b];
    if (!variants.length || variants.length > 100) return res.status(422).json({ error: "Add between 1 and 100 options." });
    await c.beginTransaction();
    const created = [];
    for (const variant of variants) {
      const [r] = await c.execute(
        `INSERT INTO product_variants(product_id,size,colour,sku,stock,low_stock_level,price_adjustment) VALUES(?,?,?,?,?,?,?)`,
        [productId, String(variant.size || "").trim(), String(variant.colour || "").trim(), variant.sku || `UKV-${nanoid(10).toUpperCase()}`, optionStock(variant.stock), +variant.low_stock_level || 5, +variant.price_adjustment || 0],
      );
      created.push(r.insertId);
    }
    await syncProductStock(c, productId);
    await c.commit();
    ok(res, { ids: created });
  } catch (e) { await c.rollback(); next(e); } finally { c.release(); }
});
// Existing options are updated in place so their ids (held in customer carts and
// order history) and stock survive an edit; only options no longer listed are removed.
app.put("/api/admin/products/:id/variants", staff, async (req, res, next) => {
  const c = await pool.getConnection();
  try {
    const productId = +req.params.id, variants = Array.isArray(req.body.variants) ? req.body.variants : [];
    if (!variants.length || variants.length > 100) return res.status(422).json({ error: "Add between 1 and 100 options." });
    await c.beginTransaction();
    const [existing] = await c.execute(`SELECT id,size,colour FROM product_variants WHERE product_id=? FOR UPDATE`, [productId]);
    const kept = new Set(), same = (a, b) => a.toLowerCase() === b.toLowerCase();
    for (const variant of variants) {
      const size = String(variant.size || "").trim(), colour = String(variant.colour || "").trim();
      const match = existing.find((row) => same(row.size, size) && same(row.colour, colour));
      if (match) {
        await c.execute(`UPDATE product_variants SET size=?,colour=?,stock=?,is_active=1 WHERE id=?`, [size, colour, optionStock(variant.stock), match.id]);
        kept.add(match.id);
      } else {
        const [r] = await c.execute(`INSERT INTO product_variants(product_id,size,colour,sku,stock,low_stock_level,price_adjustment) VALUES(?,?,?,?,?,5,0)`, [productId, size, colour, `UKV-${nanoid(10).toUpperCase()}`, optionStock(variant.stock)]);
        kept.add(r.insertId);
      }
    }
    const removed = existing.filter((row) => !kept.has(row.id)).map((row) => row.id);
    if (removed.length) await c.execute(`DELETE FROM product_variants WHERE product_id=? AND id IN (${removed.map(() => "?").join(",")})`, [productId, ...removed]);
    await syncProductStock(c, productId);
    await c.commit(); ok(res, true);
  } catch (e) { await c.rollback(); next(e); } finally { c.release(); }
});
app.get("/api/admin/orders", staff, async (req, res, next) => {
  try {
    ok(
      res,
      await rows(`SELECT * FROM orders ORDER BY created_at DESC LIMIT 300`),
    );
  } catch (e) {
    next(e);
  }
});
app.get("/api/admin/orders/:id", staff, async (req, res, next) => {
  try {
    const order = await one(`SELECT * FROM orders WHERE id=?`, [+req.params.id]);
    if (!order) return res.status(404).json({ error: "Order not found." });
    order.items = await rows(`SELECT * FROM order_items WHERE order_id=? ORDER BY id`, [order.id]);
    ok(res, order);
  } catch (e) { next(e); }
});
app.get("/api/admin/orders/:id/pdf", staff, async (req, res, next) => {
  try {
    const order = await one(`SELECT * FROM orders WHERE id=?`, [+req.params.id]);
    if (!order) return res.status(404).json({ error: "Order not found." });
    const items = await rows(`SELECT * FROM order_items WHERE order_id=? ORDER BY id`, [order.id]);
    const thermal = req.query.format === "thermal";
    const doc = new PDFDocument({ size: thermal ? [226.77, 841.89] : "A4", margin: thermal ? 14 : 45 });
    const buyerName = String(order.customer_name || "walk-in-customer").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "walk-in-customer";
    const filename = `${thermal ? "receipt" : "invoice"}-${buyerName}-${order.order_number}.pdf`;
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    doc.pipe(res);
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const label = (text, value) => { doc.font("Helvetica").fontSize(thermal ? 7 : 10).text(text, { continued: true }).font("Helvetica-Bold").text(value, { align: "right" }); };
    if (!thermal) { doc.rect(0, 0, doc.page.width, 132).fill("#f0e8da"); doc.y = 45; }
    doc.font("Helvetica-Bold").fontSize(thermal ? 13 : 22).fillColor("#23385d").text("UNIFORM KINGS", { align: "center" });
    doc.font("Helvetica").fontSize(thermal ? 6 : 9).fillColor("#667085").text("QUALITY UNIFORMS - PROUD FUTURES", { align: "center" });
    doc.moveDown(.55).fillColor(thermal ? "#172033" : "#a56f5d").font("Helvetica-Bold").fontSize(thermal ? 9 : 15).text(thermal ? "SALES RECEIPT" : "TAX INVOICE", { align: "center" });
    doc.font("Helvetica").fontSize(thermal ? 7 : 10).text(order.order_number, { align: "center" }).text(new Date(order.created_at).toLocaleString("en-KE"), { align: "center" });
    doc.moveDown(.8).strokeColor(thermal ? "#d9dee7" : "#a56f5d").lineWidth(thermal ? 1 : 2).moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width-doc.page.margins.right,doc.y).stroke().lineWidth(1).moveDown(.6);
    if (!thermal) { doc.font("Helvetica-Bold").fontSize(10).text("Billed to"); doc.font("Helvetica").text(order.customer_name); if(order.phone) doc.text(order.phone); if(order.email) doc.text(order.email); doc.moveDown(.6); }
    const left = doc.page.margins.left, columns = thermal
      ? { item: width*.48, qty: width*.11, price: width*.19, total: width*.22 }
      : { item: width*.53, qty: width*.10, price: width*.17, total: width*.20 };
    const xQty = left + columns.item, xPrice = xQty + columns.qty, xTotal = xPrice + columns.price;
    let tableY = doc.y;
    doc.rect(left, tableY, width, thermal ? 17 : 23).fill(thermal ? "#23385d" : "#a56f5d");
    doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(thermal ? 6 : 9)
      .text("ITEM", left + 4, tableY + (thermal ? 5 : 7), { width:columns.item-6 })
      .text("QTY", xQty, tableY + (thermal ? 5 : 7), { width:columns.qty, align:"center" })
      .text("PRICE", xPrice, tableY + (thermal ? 5 : 7), { width:columns.price-3, align:"right" })
      .text("TOTAL", xTotal, tableY + (thermal ? 5 : 7), { width:columns.total-4, align:"right" });
    tableY += thermal ? 17 : 23;
    items.forEach((item, index) => {
      const variant = [item.size,item.colour].filter(Boolean).join(" / ") || "Standard";
      const itemHeight = Math.max(thermal ? 30 : 34, doc.heightOfString(item.product_name, { width:columns.item-8 }) + (thermal ? 15 : 17));
      doc.rect(left, tableY, width, itemHeight).fill(index % 2 ? (thermal ? "#edf1f6" : "#f3ebe3") : (thermal ? "#fafbfd" : "#fffaf5"));
      doc.fillColor("#172033").font("Helvetica-Bold").fontSize(thermal ? 6.4 : 9).text(item.product_name, left+4, tableY+5, { width:columns.item-8 });
      doc.fillColor("#667085").font("Helvetica").fontSize(thermal ? 5.5 : 7.5).text(variant, left+4, tableY+itemHeight-(thermal ? 11 : 13), { width:columns.item-8 });
      doc.fillColor("#172033").font("Helvetica").fontSize(thermal ? 6 : 8.5).text(String(item.quantity), xQty, tableY+8, { width:columns.qty, align:"center" });
      doc.text(Number(item.unit_price).toLocaleString("en-KE"), xPrice, tableY+8, { width:columns.price-3, align:"right" });
      doc.font("Helvetica-Bold").text(Number(item.line_total).toLocaleString("en-KE"), xTotal, tableY+8, { width:columns.total-4, align:"right" });
      tableY += itemHeight;
    });
    doc.y = tableY + 5;
    doc.moveDown(.45).strokeColor("#d9dee7").moveTo(doc.page.margins.left,doc.y).lineTo(doc.page.width-doc.page.margins.right,doc.y).stroke().moveDown(.55);
    label("Subtotal  ", `KES ${Number(order.subtotal).toLocaleString("en-KE")}`); if(+order.delivery_fee) label("Delivery  ", `KES ${Number(order.delivery_fee).toLocaleString("en-KE")}`);
    doc.moveDown(.45); const totalY = doc.y;
    doc.fillColor("#172033").font("Helvetica-Bold").fontSize(thermal ? 9 : 14).text("TOTAL PAID", left, totalY, { width:width*.5 });
    doc.text(`KES ${Number(order.total).toLocaleString("en-KE")}`, left+width*.5, totalY, { width:width*.5, align:"right" });
    doc.y = totalY + (thermal ? 22 : 28);
    doc.font("Helvetica").fontSize(thermal ? 6 : 9).fillColor("#667085").text("Thank you for choosing Uniform Kings.", left, doc.y, { width, align:"center" }).text("Keep this receipt as proof of purchase.", left, doc.y, { width, align:"center" });
    doc.end();
  } catch (e) { next(e); }
});
app.post("/api/admin/walkins", staff, async (req, res, next) => {
  const c = await pool.getConnection();
  try {
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    if (!items.length) return res.status(422).json({ error: "Add at least one item to the walk-in sale." });
    await c.beginTransaction();
    let total = 0; const verified = [];
    for (const item of items) {
      const [[v]] = await c.execute(`SELECT v.*,p.name,p.id product_id,p.price,p.status FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.id=? FOR UPDATE`, [+item.variant_id || 0]);
      const quantity = Math.max(1, Math.min(+item.quantity || 1, 50));
      if (!v || v.status !== "active" || !v.is_active || v.stock < quantity) throw httpError(409, `${v ? `${v.name}${[v.size, v.colour].some(Boolean) ? ` (${[v.size, v.colour].filter(Boolean).join(" / ")})` : ""}` : "One of the selected options"} is no longer available in that quantity.`);
      const price = +v.price + +v.price_adjustment;
      total += price * quantity; verified.push({ ...v, quantity, price });
      await c.execute(`UPDATE product_variants SET stock=stock-? WHERE id=?`, [quantity, v.id]);
    }
    for (const productId of new Set(verified.map((v) => v.product_id))) await syncProductStock(c, productId);
    const orderNumber = `WK-${new Date().toISOString().slice(2,10).replaceAll("-", "")}-${nanoid(6).toUpperCase()}`;
    const [created] = await c.execute(`INSERT INTO orders(order_number,customer_name,email,phone,delivery_method,delivery_address,checkout_method,status,payment_status,subtotal,total,notes) VALUES(?,?,?,?,?,'','walkin','completed','paid',?,?,?)`, [orderNumber, String(req.body.customer_name || "Walk-in customer"), String(req.body.email || ""), String(req.body.phone || ""), "Walk-in sale", total, total, String(req.body.notes || "")]);
    for (const v of verified) {
      await c.execute(`INSERT INTO order_items(order_id,product_id,variant_id,product_name,sku,size,colour,quantity,unit_price,line_total) VALUES(?,?,?,?,?,?,?,?,?,?)`, [created.insertId,v.product_id,v.id,v.name,v.sku,v.size,v.colour,v.quantity,v.price,v.price*v.quantity]);
    }
    await c.execute(`INSERT INTO audit_logs(user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)`, [req.session.user.id,"walkin_sale_created","order",created.insertId,req.ip]);
    await c.commit(); ok(res, { id: created.insertId, order_number: orderNumber });
  } catch (e) { await c.rollback(); next(e); } finally { c.release(); }
});
app.patch("/api/admin/orders/:id", staff, async (req, res, next) => {
  try {
    const current = await one(`SELECT status FROM orders WHERE id=?`, [+req.params.id]);
    if (!current) return res.status(404).json({ error: "Order not found." });
    if (current.status === "completed") return res.status(409).json({ error: "Completed orders are locked from editing." });
    const allowedStatus = ["pending_payment","paid","processing","awaiting_personalisation","ready_dispatch","dispatched","ready_pickup","delivered","completed","cancelled","refunded"];
    const allowedPayment = ["pending","paid","failed","refunded"];
    if (!allowedStatus.includes(req.body.status) || !allowedPayment.includes(req.body.payment_status)) return res.status(422).json({ error: "Choose a valid order and payment status." });
    if (req.body.status === "completed") req.body.payment_status = "paid";
    await rows(`UPDATE orders SET customer_name=?,phone=?,email=?,delivery_address=?,status=?,payment_status=?,delivery_agent=?,tracking_note=?,notes=COALESCE(?,notes) WHERE id=?`, [
      String(req.body.customer_name || "Walk-in customer"), String(req.body.phone || ""), String(req.body.email || ""), String(req.body.delivery_address || ""), req.body.status, req.body.payment_status,
      String(req.body.delivery_agent || "").slice(0, 120) || null, String(req.body.tracking_note || "").slice(0, 2000) || null,
      req.body.notes === undefined ? null : String(req.body.notes).slice(0, 4000), +req.params.id,
    ]);
    // Cancelling or refunding an order puts its stock back on the shelf once.
    if (["cancelled", "refunded"].includes(req.body.status) && !["cancelled", "refunded"].includes(current.status)) {
      const items = await rows(`SELECT variant_id,product_id,quantity FROM order_items WHERE order_id=? AND variant_id IS NOT NULL`, [+req.params.id]);
      for (const item of items) {
        await rows(`UPDATE product_variants SET stock=stock+? WHERE id=?`, [item.quantity, item.variant_id]);
        await rows(`INSERT INTO stock_movements(variant_id,product_id,change_qty,reason,reference,user_id) VALUES(?,?,?,'returned',?,?)`, [item.variant_id, item.product_id, item.quantity, `order-${req.params.id}`, req.session.user.id]);
        await rows(`UPDATE products SET stock=(SELECT COALESCE(SUM(stock),0) FROM product_variants WHERE product_id=? AND is_active=1) WHERE id=?`, [item.product_id, item.product_id]);
        sendRestockAlerts(item.variant_id).catch(console.error);
      }
    }
    if (req.body.status !== current.status) notifyOrderStatus(+req.params.id).catch(console.error);
    await rows(
      `INSERT INTO audit_logs(user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)`,
      [
        req.session.user.id,
        "order_status_updated",
        "order",
        req.params.id,
        req.ip,
      ],
    );
    ok(res, true);
  } catch (e) {
    next(e);
  }
});
app.get("/api/admin/checkout", staff, async (req, res, next) => {
  try {
    ok(
      res,
      await rows(`SELECT * FROM checkout_methods ORDER BY sort_order,name`),
    );
  } catch (e) {
    next(e);
  }
});
app.get("/api/admin/hero-images", staff, async (req, res, next) => {
  try { ok(res, await rows(`SELECT * FROM hero_images ORDER BY sort_order,id`)); } catch (e) { next(e); }
});
app.post("/api/admin/hero-images", staff, upload.fields([{ name:"desktop_image", maxCount:1 }, { name:"mobile_image", maxCount:1 }]), async (req, res, next) => {
  try {
    const desktop = req.files?.desktop_image?.[0], mobile = req.files?.mobile_image?.[0];
    if (!desktop) return res.status(422).json({ error:"A desktop hero image is required." });
    const result = await rows(`INSERT INTO hero_images(image_path,mobile_image_path,alt_text,sort_order,is_active) VALUES(?,?,?,?,1)`, [`/uploads/${desktop.filename}`, mobile ? `/uploads/${mobile.filename}` : null, String(req.body.alt_text||"Uniform Kings collection"), +req.body.sort_order||0]);
    ok(res, { id:result.insertId });
  } catch (e) { next(e); }
});
app.patch("/api/admin/hero-images/:id", staff, async (req, res, next) => {
  try { await rows(`UPDATE hero_images SET is_active=? WHERE id=?`, [req.body.is_active?1:0,+req.params.id]); ok(res,true); } catch (e) { next(e); }
});
app.delete("/api/admin/hero-images/:id", staff, async (req, res, next) => {
  try {
    const image = await one(`SELECT image_path,mobile_image_path FROM hero_images WHERE id=?`, [+req.params.id]);
    if (!image) return res.status(404).json({ error: "Hero image not found." });
    await rows(`DELETE FROM hero_images WHERE id=?`, [+req.params.id]);
    await Promise.all([removeUploadedFile(image.image_path), removeUploadedFile(image.mobile_image_path)]);
    ok(res, true);
  } catch (e) { next(e); }
});
app.get("/api/admin/users", superAdmin, async (req, res, next) => {
  try {
    const q = String(req.query.q || "").trim();
    const users = await rows(`SELECT id,name,email,role,status,last_login_at,created_at FROM users ${q ? "WHERE name LIKE ? OR email LIKE ?" : ""} ORDER BY role='customer',name LIMIT 200`, q ? [`%${q}%`, `%${q}%`] : []);
    ok(res, { roles: USER_ROLES, users });
  } catch (e) { next(e); }
});
app.patch("/api/admin/users/:id", superAdmin, async (req, res, next) => {
  try {
    const role = String(req.body.role || "");
    if (!USER_ROLES.includes(role)) return res.status(422).json({ error: "Choose a valid role." });
    if (+req.params.id === +req.session.user.id) return res.status(409).json({ error: "You cannot change your own role." });
    const status = ["active", "blocked"].includes(req.body.status) ? req.body.status : null;
    const result = await rows(`UPDATE users SET role=?,status=COALESCE(?,status),notes=COALESCE(?,notes) WHERE id=?`, [role, status, req.body.notes === undefined ? null : String(req.body.notes).slice(0, 2000), +req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ error: "Account not found." });
    await rows(`INSERT INTO audit_logs(user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)`, [req.session.user.id, `user_role_set:${role}`, "user", +req.params.id, req.ip]);
    ok(res, true);
  } catch (e) { next(e); }
});
app.get("/api/admin/settings", staff, async (req, res, next) => {
  try {
    const data = await rows("SELECT setting_key,setting_value FROM settings WHERE setting_key IN ('site_name','contact_phone','contact_email','whatsapp_number')");
    ok(res, Object.fromEntries(data.map((row) => [row.setting_key, row.setting_value || ""])));
  } catch (e) { next(e); }
});
app.patch("/api/admin/settings", staff, async (req, res, next) => {
  try {
    const allowed = ["site_name", "contact_phone", "contact_email", "whatsapp_number"];
    for (const key of allowed) {
      if (Object.hasOwn(req.body, key)) await rows("INSERT INTO settings(setting_key,setting_value) VALUES(?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)", [key, String(req.body[key] || "").trim()]);
    }
    ok(res, true);
  } catch (e) { next(e); }
});
app.patch("/api/admin/checkout/:id", staff, async (req, res, next) => {
  const c = await pool.getConnection();
  try {
    const b = req.body;
    await c.beginTransaction();
    if (b.is_default) await c.execute(`UPDATE checkout_methods SET is_default=FALSE`);
    await c.execute(
      `UPDATE checkout_methods SET name=?,instructions=?,is_enabled=?,is_default=?,config_json=? WHERE id=?`,
      [
        b.name,
        b.instructions || null,
        b.is_enabled ? 1 : 0,
        b.is_enabled && b.is_default ? 1 : 0,
        JSON.stringify(b.config || {}),
        req.params.id,
      ],
    );
    await c.commit();
    if (b.config?.whatsapp_number)
      await rows(
        `INSERT INTO settings(setting_key,setting_value) VALUES('whatsapp_number',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)`,
        [b.config.whatsapp_number],
      );
    ok(res, true);
  } catch (e) {
    await c.rollback();
    next(e);
  } finally {
    c.release();
  }
});
/* ---------- Coupons, reviews, returns, quotations, messages, delivery and packages ---------- */
app.get("/api/admin/coupons", staff, async (req, res, next) => {
  try { ok(res, await rows(`SELECT c.*,cat.name category_name,s.name school_name FROM coupons c LEFT JOIN categories cat ON cat.id=c.category_id LEFT JOIN schools s ON s.id=c.school_id ORDER BY c.is_active DESC,c.created_at DESC`)); } catch (e) { next(e); }
});
const couponFields = (body) => [
  String(body.code || "").trim().toUpperCase().slice(0, 40),
  String(body.description || "").slice(0, 190) || null,
  ["percent", "fixed", "free_delivery"].includes(body.discount_type) ? body.discount_type : "percent",
  Math.max(0, +body.value || 0),
  Math.max(0, +body.min_subtotal || 0),
  Math.max(0, Number.parseInt(body.min_quantity, 10) || 0),
  +body.category_id || null,
  +body.school_id || null,
  body.starts_at ? String(body.starts_at).slice(0, 19).replace("T", " ") : null,
  body.ends_at ? String(body.ends_at).slice(0, 19).replace("T", " ") : null,
  body.usage_limit === "" || body.usage_limit === undefined || body.usage_limit === null ? null : Math.max(1, Number.parseInt(body.usage_limit, 10) || 1),
  body.is_active === false || body.is_active === "false" ? 0 : 1,
];
app.post("/api/admin/coupons", staff, async (req, res, next) => {
  try {
    const values = couponFields(req.body);
    if (!values[0]) return res.status(422).json({ error: "Enter a coupon code." });
    await rows(`INSERT INTO coupons(code,description,discount_type,value,min_subtotal,min_quantity,category_id,school_id,starts_at,ends_at,usage_limit,is_active) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, values);
    ok(res, { message: "Coupon created." });
  } catch (e) { next(e); }
});
app.patch("/api/admin/coupons/:id", staff, async (req, res, next) => {
  try {
    const values = couponFields(req.body);
    await rows(`UPDATE coupons SET code=?,description=?,discount_type=?,value=?,min_subtotal=?,min_quantity=?,category_id=?,school_id=?,starts_at=?,ends_at=?,usage_limit=?,is_active=? WHERE id=?`, [...values, +req.params.id]);
    ok(res, { message: "Coupon updated." });
  } catch (e) { next(e); }
});
app.delete("/api/admin/coupons/:id", staff, async (req, res, next) => {
  try { await rows(`DELETE FROM coupons WHERE id=?`, [+req.params.id]); ok(res, true); } catch (e) { next(e); }
});

app.get("/api/admin/reviews", staff, async (req, res, next) => {
  try {
    const status = ["pending", "published", "rejected"].includes(req.query.status) ? req.query.status : null;
    ok(res, await rows(`SELECT r.*,p.name product_name,p.slug product_slug FROM product_reviews r JOIN products p ON p.id=r.product_id ${status ? "WHERE r.status=?" : ""} ORDER BY r.created_at DESC LIMIT 300`, status ? [status] : []));
  } catch (e) { next(e); }
});
app.patch("/api/admin/reviews/:id", staff, async (req, res, next) => {
  try {
    const status = ["pending", "published", "rejected"].includes(req.body.status) ? req.body.status : null;
    if (!status) return res.status(422).json({ error: "Choose a valid review status." });
    const review = await one(`SELECT product_id FROM product_reviews WHERE id=?`, [+req.params.id]);
    if (!review) return res.status(404).json({ error: "Review not found." });
    await rows(`UPDATE product_reviews SET status=? WHERE id=?`, [status, +req.params.id]);
    await refreshProductRating(review.product_id);
    ok(res, { message: "Review updated." });
  } catch (e) { next(e); }
});
app.delete("/api/admin/reviews/:id", staff, async (req, res, next) => {
  try {
    const review = await one(`SELECT product_id FROM product_reviews WHERE id=?`, [+req.params.id]);
    await rows(`DELETE FROM product_reviews WHERE id=?`, [+req.params.id]);
    if (review) await refreshProductRating(review.product_id);
    ok(res, true);
  } catch (e) { next(e); }
});

app.get("/api/admin/returns", staff, async (req, res, next) => {
  try {
    ok(res, await rows(`SELECT r.*,o.order_number,o.customer_name,o.email,o.phone,oi.product_name,oi.size,oi.colour FROM return_requests r JOIN orders o ON o.id=r.order_id LEFT JOIN order_items oi ON oi.id=r.order_item_id ORDER BY r.created_at DESC LIMIT 300`));
  } catch (e) { next(e); }
});
app.patch("/api/admin/returns/:id", staff, async (req, res, next) => {
  try {
    const status = ["requested", "approved", "rejected", "received", "completed"].includes(req.body.status) ? req.body.status : null;
    if (!status) return res.status(422).json({ error: "Choose a valid request status." });
    await rows(`UPDATE return_requests SET status=?,admin_notes=? WHERE id=?`, [status, String(req.body.admin_notes || "").slice(0, 2000) || null, +req.params.id]);
    const request = await one(`SELECT r.*,o.email,o.order_number FROM return_requests r JOIN orders o ON o.id=r.order_id WHERE r.id=?`, [+req.params.id]);
    if (request?.email)
      sendEmail({
        to: request.email,
        subject: `Your ${request.request_type} request ${request.reference} is ${status}`,
        html: `<h2>Request update</h2><p>Your ${escapeHtml(request.request_type)} request for order <b>${escapeHtml(request.order_number)}</b> is now <b>${escapeHtml(status)}</b>.</p>${request.admin_notes ? `<p>${escapeHtml(request.admin_notes)}</p>` : ""}`,
      }).catch(console.error);
    ok(res, { message: "Request updated." });
  } catch (e) { next(e); }
});

app.get("/api/admin/quotes", staff, async (req, res, next) => {
  try { ok(res, await rows(`SELECT * FROM quote_requests ORDER BY created_at DESC LIMIT 300`)); } catch (e) { next(e); }
});
app.patch("/api/admin/quotes/:id", staff, async (req, res, next) => {
  try {
    const status = ["new", "contacted", "quoted", "won", "closed"].includes(req.body.status) ? req.body.status : null;
    if (!status) return res.status(422).json({ error: "Choose a valid status." });
    await rows(`UPDATE quote_requests SET status=?,admin_notes=? WHERE id=?`, [status, String(req.body.admin_notes || "").slice(0, 2000) || null, +req.params.id]);
    ok(res, { message: "Quotation updated." });
  } catch (e) { next(e); }
});

app.get("/api/admin/messages", staff, async (req, res, next) => {
  try { ok(res, await rows(`SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 300`)); } catch (e) { next(e); }
});
app.patch("/api/admin/messages/:id", staff, async (req, res, next) => {
  try {
    const status = ["new", "answered", "closed"].includes(req.body.status) ? req.body.status : "answered";
    await rows(`UPDATE contact_messages SET status=? WHERE id=?`, [status, +req.params.id]);
    ok(res, true);
  } catch (e) { next(e); }
});

app.get("/api/admin/newsletter", staff, async (req, res, next) => {
  try { ok(res, await rows(`SELECT * FROM newsletter_subscribers WHERE is_active=1 ORDER BY created_at DESC LIMIT 1000`)); } catch (e) { next(e); }
});

app.get("/api/admin/customers", staff, async (req, res, next) => {
  try {
    const q = String(req.query.q || "").trim();
    const where = ["u.role='customer'"], params = [];
    if (q) { where.push("(u.name LIKE ? OR u.email LIKE ? OR u.phone LIKE ?)"); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    ok(res, await rows(`SELECT u.id,u.name,u.email,u.phone,u.status,u.notes,u.created_at,u.last_login_at,(SELECT COUNT(*) FROM orders o WHERE o.user_id=u.id) orders,(SELECT COALESCE(SUM(o.total),0) FROM orders o WHERE o.user_id=u.id AND o.payment_status='paid') spend FROM users u WHERE ${where.join(" AND ")} ORDER BY u.created_at DESC LIMIT 400`, params));
  } catch (e) { next(e); }
});
app.get("/api/admin/customers/:id", staff, async (req, res, next) => {
  try {
    const customer = await one(`SELECT id,name,email,phone,status,notes,created_at,last_login_at FROM users WHERE id=? AND role='customer'`, [+req.params.id]);
    if (!customer) return res.status(404).json({ error: "Customer not found." });
    customer.orders = await rows(`SELECT order_number,status,payment_status,total,created_at FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 50`, [customer.id]);
    customer.children = await rows(`SELECT c.name,c.grade,c.clothing_size,c.shoe_size,s.name school_name FROM child_profiles c LEFT JOIN schools s ON s.id=c.school_id WHERE c.user_id=?`, [customer.id]);
    ok(res, customer);
  } catch (e) { next(e); }
});
app.patch("/api/admin/customers/:id", staff, async (req, res, next) => {
  try {
    const status = ["active", "blocked"].includes(req.body.status) ? req.body.status : null;
    await rows(`UPDATE users SET status=COALESCE(?,status),notes=COALESCE(?,notes) WHERE id=? AND role='customer'`, [status, req.body.notes === undefined ? null : String(req.body.notes).slice(0, 2000), +req.params.id]);
    ok(res, { message: "Customer updated." });
  } catch (e) { next(e); }
});

/* ---------- Delivery zones and pickup points ---------- */
app.get("/api/admin/delivery", staff, async (req, res, next) => {
  try {
    ok(res, {
      zones: await rows(`SELECT * FROM delivery_zones ORDER BY sort_order,name`),
      pickups: await rows(`SELECT * FROM pickup_locations ORDER BY sort_order,name`),
    });
  } catch (e) { next(e); }
});
app.post("/api/admin/delivery/zones", staff, async (req, res, next) => {
  try {
    if (!String(req.body.name || "").trim()) return res.status(422).json({ error: "Enter a zone name." });
    await rows(`INSERT INTO delivery_zones(name,county,towns,fee,free_over,lead_time,sort_order,is_active) VALUES(?,?,?,?,?,?,?,1)`, [
      String(req.body.name).slice(0, 120), String(req.body.county || "").slice(0, 80) || null, String(req.body.towns || "").slice(0, 500) || null,
      Math.max(0, +req.body.fee || 0), req.body.free_over === "" || req.body.free_over === undefined ? null : Math.max(0, +req.body.free_over || 0),
      String(req.body.lead_time || "").slice(0, 120) || null, Number.parseInt(req.body.sort_order, 10) || 0,
    ]);
    ok(res, { message: "Delivery zone added." });
  } catch (e) { next(e); }
});
app.patch("/api/admin/delivery/zones/:id", staff, async (req, res, next) => {
  try {
    await rows(`UPDATE delivery_zones SET name=?,county=?,towns=?,fee=?,free_over=?,lead_time=?,sort_order=?,is_active=? WHERE id=?`, [
      String(req.body.name || "").slice(0, 120), String(req.body.county || "").slice(0, 80) || null, String(req.body.towns || "").slice(0, 500) || null,
      Math.max(0, +req.body.fee || 0), req.body.free_over === "" || req.body.free_over === undefined || req.body.free_over === null ? null : Math.max(0, +req.body.free_over || 0),
      String(req.body.lead_time || "").slice(0, 120) || null, Number.parseInt(req.body.sort_order, 10) || 0,
      req.body.is_active === false || req.body.is_active === "false" ? 0 : 1, +req.params.id,
    ]);
    ok(res, { message: "Delivery zone updated." });
  } catch (e) { next(e); }
});
app.delete("/api/admin/delivery/zones/:id", staff, async (req, res, next) => {
  try { await rows(`DELETE FROM delivery_zones WHERE id=?`, [+req.params.id]); ok(res, true); } catch (e) { next(e); }
});
app.post("/api/admin/delivery/pickups", staff, async (req, res, next) => {
  try {
    if (!String(req.body.name || "").trim()) return res.status(422).json({ error: "Enter a pickup point name." });
    await rows(`INSERT INTO pickup_locations(name,address,county,phone,opening_hours,sort_order,is_active) VALUES(?,?,?,?,?,?,1)`, [
      String(req.body.name).slice(0, 120), String(req.body.address || "").slice(0, 255) || null, String(req.body.county || "").slice(0, 80) || null,
      String(req.body.phone || "").slice(0, 40) || null, String(req.body.opening_hours || "").slice(0, 190) || null, Number.parseInt(req.body.sort_order, 10) || 0,
    ]);
    ok(res, { message: "Pickup point added." });
  } catch (e) { next(e); }
});
app.patch("/api/admin/delivery/pickups/:id", staff, async (req, res, next) => {
  try {
    await rows(`UPDATE pickup_locations SET name=?,address=?,county=?,phone=?,opening_hours=?,sort_order=?,is_active=? WHERE id=?`, [
      String(req.body.name || "").slice(0, 120), String(req.body.address || "").slice(0, 255) || null, String(req.body.county || "").slice(0, 80) || null,
      String(req.body.phone || "").slice(0, 40) || null, String(req.body.opening_hours || "").slice(0, 190) || null,
      Number.parseInt(req.body.sort_order, 10) || 0, req.body.is_active === false || req.body.is_active === "false" ? 0 : 1, +req.params.id,
    ]);
    ok(res, { message: "Pickup point updated." });
  } catch (e) { next(e); }
});
app.delete("/api/admin/delivery/pickups/:id", staff, async (req, res, next) => {
  try { await rows(`DELETE FROM pickup_locations WHERE id=?`, [+req.params.id]); ok(res, true); } catch (e) { next(e); }
});

/* ---------- Uniform packages ---------- */
app.get("/api/admin/packages", staff, async (req, res, next) => {
  try {
    const packages = await rows(`SELECT k.*,s.name school_name FROM uniform_packages k LEFT JOIN schools s ON s.id=k.school_id ORDER BY k.name`);
    for (const pack of packages)
      pack.items = await rows(`SELECT pi.id,pi.quantity,p.name,p.id product_id,p.price FROM uniform_package_items pi JOIN products p ON p.id=pi.product_id WHERE pi.package_id=? ORDER BY pi.sort_order`, [pack.id]);
    ok(res, packages);
  } catch (e) { next(e); }
});
app.post("/api/admin/packages", staff, async (req, res, next) => {
  try {
    const name = String(req.body.name || "").trim();
    if (!name) return res.status(422).json({ error: "Enter a package name." });
    const result = await rows(`INSERT INTO uniform_packages(name,slug,school_id,description,discount_percent) VALUES(?,?,?,?,?)`, [
      name.slice(0, 190), `${slugify(name)}-${nanoid(4).toLowerCase()}`, +req.body.school_id || null,
      String(req.body.description || "").slice(0, 2000) || null, Math.max(0, Math.min(90, +req.body.discount_percent || 0)),
    ]);
    ok(res, { id: result.insertId, message: "Package created." });
  } catch (e) { next(e); }
});
app.patch("/api/admin/packages/:id", staff, async (req, res, next) => {
  try {
    await rows(`UPDATE uniform_packages SET name=?,school_id=?,description=?,discount_percent=?,is_active=? WHERE id=?`, [
      String(req.body.name || "").slice(0, 190), +req.body.school_id || null, String(req.body.description || "").slice(0, 2000) || null,
      Math.max(0, Math.min(90, +req.body.discount_percent || 0)), req.body.is_active === false || req.body.is_active === "false" ? 0 : 1, +req.params.id,
    ]);
    ok(res, { message: "Package updated." });
  } catch (e) { next(e); }
});
app.delete("/api/admin/packages/:id", staff, async (req, res, next) => {
  try { await rows(`DELETE FROM uniform_packages WHERE id=?`, [+req.params.id]); ok(res, true); } catch (e) { next(e); }
});
app.post("/api/admin/packages/:id/items", staff, async (req, res, next) => {
  try {
    const product = await one(`SELECT id FROM products WHERE id=?`, [+req.body.product_id || 0]);
    if (!product) return res.status(404).json({ error: "Product not found." });
    await rows(`INSERT INTO uniform_package_items(package_id,product_id,quantity,sort_order) VALUES(?,?,?,?)`, [
      +req.params.id, product.id, Math.max(1, Number.parseInt(req.body.quantity, 10) || 1), Number.parseInt(req.body.sort_order, 10) || 0,
    ]);
    ok(res, { message: "Item added to the package." });
  } catch (e) { next(e); }
});
app.delete("/api/admin/packages/:id/items/:itemId", staff, async (req, res, next) => {
  try { await rows(`DELETE FROM uniform_package_items WHERE id=? AND package_id=?`, [+req.params.itemId, +req.params.id]); ok(res, true); } catch (e) { next(e); }
});

/* ---------- Inventory movements ---------- */
app.get("/api/admin/inventory/movements", staff, async (req, res, next) => {
  try {
    ok(res, await rows(`SELECT m.*,p.name product_name,v.size,v.colour,u.name staff_name FROM stock_movements m LEFT JOIN products p ON p.id=m.product_id LEFT JOIN product_variants v ON v.id=m.variant_id LEFT JOIN users u ON u.id=m.user_id ORDER BY m.created_at DESC LIMIT 300`));
  } catch (e) { next(e); }
});
app.post("/api/admin/inventory/adjust", staff, async (req, res, next) => {
  try {
    const reasons = ["restock", "damaged", "returned", "correction"];
    const reason = reasons.includes(req.body.reason) ? req.body.reason : "correction";
    const change = Math.trunc(+req.body.change_qty || 0);
    if (!change) return res.status(422).json({ error: "Enter how many items to add or remove." });
    const variant = await one(`SELECT id,product_id,stock FROM product_variants WHERE id=?`, [+req.body.variant_id || 0]);
    if (!variant) return res.status(404).json({ error: "Stock option not found." });
    if (variant.stock + change < 0) return res.status(422).json({ error: "That would take the stock below zero." });
    await rows(`UPDATE product_variants SET stock=stock+? WHERE id=?`, [change, variant.id]);
    await rows(`UPDATE products SET stock=(SELECT COALESCE(SUM(stock),0) FROM product_variants WHERE product_id=? AND is_active=1) WHERE id=?`, [variant.product_id, variant.product_id]);
    await rows(`INSERT INTO stock_movements(variant_id,product_id,change_qty,reason,reference,user_id) VALUES(?,?,?,?,?,?)`, [
      variant.id, variant.product_id, change, reason, String(req.body.reference || "").slice(0, 60) || null, req.session.user.id,
    ]);
    if (change > 0) sendRestockAlerts(variant.id).catch(console.error);
    ok(res, { message: "Stock updated." });
  } catch (e) { next(e); }
});

/* ---------- Reports ---------- */
// Every report is streamed as CSV, which opens directly in Excel.
const REPORTS = {
  sales: ["Daily sales", `SELECT DATE(created_at) AS day,COUNT(*) AS orders,SUM(subtotal) AS subtotal,SUM(discount) AS discount,SUM(delivery_fee) AS delivery,SUM(total) AS total FROM orders WHERE payment_status='paid' GROUP BY DATE(created_at) ORDER BY day DESC`],
  orders: ["Orders", `SELECT order_number,created_at,customer_name,email,phone,status,payment_status,checkout_method,delivery_method,county,town,subtotal,discount,delivery_fee,total FROM orders ORDER BY created_at DESC`],
  products: ["Products", `SELECT p.sku,p.name,c.name AS category,s.name AS school,p.price,p.compare_price,p.stock,p.status,p.rating_average,p.rating_count FROM products p LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN schools s ON s.id=p.school_id ORDER BY p.name`],
  stock: ["Stock by option", `SELECT p.name AS product,v.sku,v.size,v.colour,v.stock,v.low_stock_level,p.status FROM product_variants v JOIN products p ON p.id=v.product_id ORDER BY v.stock ASC`],
  customers: ["Customers", `SELECT u.name,u.email,u.phone,u.status,u.created_at,COUNT(o.id) AS orders,COALESCE(SUM(o.total),0) AS spend FROM users u LEFT JOIN orders o ON o.user_id=u.id AND o.payment_status='paid' WHERE u.role='customer' GROUP BY u.id ORDER BY spend DESC`],
  schools: ["Schools", `SELECT s.name,s.location,s.school_type,COUNT(DISTINCT p.id) AS products,COALESCE(SUM(oi.line_total),0) AS revenue FROM schools s LEFT JOIN products p ON p.school_id=s.id LEFT JOIN order_items oi ON oi.product_id=p.id GROUP BY s.id ORDER BY revenue DESC`],
  deliveries: ["Deliveries", `SELECT order_number,created_at,delivery_method,county,town,pickup_location,delivery_agent,status,delivery_fee FROM orders ORDER BY created_at DESC`],
  payments: ["Payments", `SELECT checkout_method,payment_status,COUNT(*) AS orders,SUM(total) AS total FROM orders GROUP BY checkout_method,payment_status ORDER BY total DESC`],
  discounts: ["Discounts", `SELECT c.code,c.discount_type,c.value,c.used_count,c.usage_limit,c.is_active,COALESCE(SUM(o.discount),0) AS discounted FROM coupons c LEFT JOIN orders o ON o.coupon_code=c.code GROUP BY c.id ORDER BY c.used_count DESC`],
  returns: ["Returns and exchanges", `SELECT r.reference,r.created_at,o.order_number,r.request_type,r.reason,r.status,r.preferred_size FROM return_requests r JOIN orders o ON o.id=r.order_id ORDER BY r.created_at DESC`],
  quotes: ["Bulk quotations", `SELECT reference,created_at,organisation,organisation_type,contact_person,phone,email,uniform_type,quantity,status FROM quote_requests ORDER BY created_at DESC`],
  newsletter: ["Newsletter subscribers", `SELECT email,name,source,created_at FROM newsletter_subscribers WHERE is_active=1 ORDER BY created_at DESC`],
  staff: ["Staff activity", `SELECT a.created_at,u.name AS staff,u.role,a.action,a.entity_type,a.entity_id,a.ip_address FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT 5000`],
};
const csvCell = (value) => {
  if (value === null || value === undefined) return "";
  const text = value instanceof Date ? value.toISOString().slice(0, 19).replace("T", " ") : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
app.get("/api/admin/reports", staff, (req, res) =>
  ok(res, Object.entries(REPORTS).map(([key, [label]]) => ({ key, label }))));
app.get("/api/admin/reports/:name.csv", staff, async (req, res, next) => {
  try {
    const report = REPORTS[req.params.name];
    if (!report) return res.status(404).json({ error: "Report not found." });
    const data = await rows(report[1]);
    const headers = data.length ? Object.keys(data[0]) : ["No data"];
    const csv = [headers.join(","), ...data.map((row) => headers.map((header) => csvCell(row[header])).join(","))].join("\r\n");
    await rows(`INSERT INTO audit_logs(user_id,action,entity_type,ip_address) VALUES(?,?,?,?)`, [req.session.user.id, `report_downloaded:${req.params.name}`, "report", req.ip]);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="uniform-kings-${req.params.name}-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send("\uFEFF" + csv);
  } catch (e) { next(e); }
});

/* ---------- Bulk product import ---------- */
// Accepts the CSV columns name,sku,category,school,price,compare_price,stock,size,colour,description.
app.post("/api/admin/products/import", staff, uploadData.single("file"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(422).json({ error: "Attach a CSV file." });
    const text = await readFile(join(uploadsPath, req.file.filename), "utf8");
    await removeUploadedFile(`/uploads/${req.file.filename}`);
    const lines = text.split(/\r?\n/).filter((line) => line.trim());
    if (lines.length < 2) return res.status(422).json({ error: "The file has no product rows." });
    const parseLine = (line) => {
      const cells = []; let current = "", quoted = false;
      for (let index = 0; index < line.length; index++) {
        const character = line[index];
        if (quoted) {
          if (character === '"' && line[index + 1] === '"') { current += '"'; index++; }
          else if (character === '"') quoted = false;
          else current += character;
        } else if (character === '"') quoted = true;
        else if (character === ",") { cells.push(current); current = ""; }
        else current += character;
      }
      cells.push(current);
      return cells.map((cell) => cell.trim());
    };
    const headers = parseLine(lines[0]).map((header) => header.toLowerCase());
    const created = [], skipped = [];
    for (const line of lines.slice(1, 1001)) {
      const cells = parseLine(line);
      const row = Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? ""]));
      if (!row.name || !row.price) { skipped.push(row.name || "(unnamed row)"); continue; }
      const category = row.category ? await one(`SELECT id FROM categories WHERE slug=? OR name=?`, [slugify(row.category), row.category]) : null;
      const school = row.school ? await one(`SELECT id FROM schools WHERE slug=? OR name=?`, [slugify(row.school), row.school]) : null;
      const sku = (row.sku || `UK-${nanoid(8).toUpperCase()}`).slice(0, 80);
      if (await one(`SELECT id FROM products WHERE sku=?`, [sku])) { skipped.push(row.name); continue; }
      const result = await rows(`INSERT INTO products(category_id,school_id,name,slug,sku,short_description,description,price,compare_price,stock,status) VALUES(?,?,?,?,?,?,?,?,?,?,'draft')`, [
        category?.id || null, school?.id || null, row.name.slice(0, 190), `${slugify(row.name)}-${nanoid(4).toLowerCase()}`, sku,
        (row.short_description || "").slice(0, 300) || null, (row.description || "").slice(0, 5000) || null,
        Math.max(0, +row.price || 0), row.compare_price ? Math.max(0, +row.compare_price) : null, Math.max(0, Number.parseInt(row.stock, 10) || 0),
      ]);
      await rows(`INSERT INTO product_variants(product_id,size,colour,sku,stock) VALUES(?,?,?,?,?)`, [
        result.insertId, (row.size || "").slice(0, 80), (row.colour || "").slice(0, 80), `${sku}-${nanoid(4).toUpperCase()}`, Math.max(0, Number.parseInt(row.stock, 10) || 0),
      ]);
      created.push(row.name);
    }
    ok(res, { message: `${created.length} product${created.length === 1 ? "" : "s"} imported as drafts.`, created: created.length, skipped });
  } catch (e) { next(e); }
});

app.post("/api/admin/schools/:id/logo", staff, upload.single("logo"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(422).json({ error: "Choose a logo image." });
    const school = await one(`SELECT logo_path FROM schools WHERE id=?`, [+req.params.id]);
    if (!school) return res.status(404).json({ error: "School not found." });
    await rows(`UPDATE schools SET logo_path=? WHERE id=?`, [`/uploads/${req.file.filename}`, +req.params.id]);
    await removeUploadedFile(school.logo_path);
    ok(res, { logo_path: `/uploads/${req.file.filename}` });
  } catch (e) { next(e); }
});

app.get("/api/seo/merchant-feed.xml", async (_req, res, next) => {
  try {
    const website = String(process.env.FRONTEND_URL || "https://uniformkings.co.ke").split(",")[0].replace(/\/$/, "");
    const api = String(process.env.API_URL || "https://api.uniformkings.co.ke").replace(/\/$/, "");
    const xml = (value) => String(value ?? "").replace(/[<>&'\"]/g, (character) => ({ "<":"&lt;", ">":"&gt;", "&":"&amp;", "'":"&apos;", '\"':"&quot;" })[character]);
    const products = await rows(`SELECT p.id,p.name,p.slug,p.short_description,p.description,p.price,p.stock,p.sku,p.brand,p.product_type,CASE LOWER(p.gender) WHEN 'boys' THEN 'male' WHEN 'men' THEN 'male' WHEN 'girls' THEN 'female' WHEN 'women' THEN 'female' WHEN 'unisex' THEN 'unisex' ELSE NULL END gender,CASE LOWER(p.age_group) WHEN 'adult' THEN 'adult' WHEN 'kids' THEN 'kids' WHEN 'teen' THEN 'kids' ELSE NULL END age_group,p.material,p.google_product_category,c.name category_name,i.image_path FROM products p LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN product_images i ON i.id=(SELECT MIN(id) FROM product_images WHERE product_id=p.id) WHERE p.status='active' AND i.image_path IS NOT NULL ORDER BY p.updated_at DESC`);
    res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>Uniform Kings Kenya</title><link>${xml(website)}</link><description>School uniforms, shoes, sportswear and professional uniforms in Kenya.</description>${products.map((product) => `<item><g:id>${xml(product.sku || product.id)}</g:id><g:title>${xml(product.name)}</g:title><g:description>${xml(product.short_description || product.description || `${product.name} from Uniform Kings Kenya.`)}</g:description><g:link>${xml(`${website}/product/${product.slug}`)}</g:link><g:image_link>${xml(`${api}${product.image_path}`)}</g:image_link><g:availability>${+product.stock > 0 ? "in_stock" : "out_of_stock"}</g:availability><g:price>${Number(product.price).toFixed(2)} KES</g:price><g:condition>new</g:condition><g:brand>${xml(product.brand || "Uniform Kings")}</g:brand><g:product_type>${xml(product.product_type || product.category_name || "Uniforms")}</g:product_type>${product.google_product_category ? `<g:google_product_category>${xml(product.google_product_category)}</g:google_product_category>` : ""}${product.gender ? `<g:gender>${xml(product.gender)}</g:gender>` : ""}${product.age_group ? `<g:age_group>${xml(product.age_group)}</g:age_group>` : ""}${product.material ? `<g:material>${xml(product.material)}</g:material>` : ""}</item>`).join("")}</channel></rss>`);
  } catch (error) { next(error); }
});

app.get("/api/seo/sitemap.xml", async (_req, res, next) => {
  try {
    const website = String(process.env.FRONTEND_URL || "https://uniformkings.co.ke").split(",")[0].replace(/\/$/, "");
    const xml = (value) => String(value).replace(/[<>&'\"]/g, (character) => ({ "<":"&lt;", ">":"&gt;", "&":"&amp;", "'":"&apos;", '\"':"&quot;" })[character]);
    const [products, categories, schools, packages] = await Promise.all([
      rows("SELECT slug,updated_at FROM products WHERE status='active' ORDER BY updated_at DESC"),
      rows("SELECT slug,created_at AS updated_at FROM categories WHERE is_active=1 ORDER BY sort_order,name"),
      rows("SELECT slug,created_at AS updated_at FROM schools WHERE is_active=1 ORDER BY name"),
      rows("SELECT slug,created_at AS updated_at FROM uniform_packages WHERE is_active=1 ORDER BY name"),
    ]);
    const urls = [
      ["/", new Date(), "daily", "1.0"],
      ["/shop", new Date(), "daily", "0.9"],
      ["/about", new Date(), "monthly", "0.6"],
      ["/delivery", new Date(), "monthly", "0.5"],
      ["/returns", new Date(), "monthly", "0.5"],
      ["/privacy", new Date(), "yearly", "0.3"],
      ["/terms", new Date(), "yearly", "0.3"],
      ["/refunds", new Date(), "yearly", "0.3"],
      ["/faq", new Date(), "monthly", "0.5"],
      ["/contact", new Date(), "monthly", "0.6"],
      ["/size-guide", new Date(), "monthly", "0.6"],
      ["/schools", new Date(), "weekly", "0.9"],
      ["/bulk-orders", new Date(), "monthly", "0.7"],
      ["/packages", new Date(), "weekly", "0.7"],
      ["/track", new Date(), "monthly", "0.4"],
      ...schools.map((school) => [`/school/${encodeURIComponent(school.slug)}`, school.updated_at, "weekly", "0.8"]),
      ...packages.map((pack) => [`/package/${encodeURIComponent(pack.slug)}`, pack.updated_at, "weekly", "0.6"]),
      ...categories.map((category) => [`/shop?category=${encodeURIComponent(category.slug)}`, category.updated_at, "weekly", "0.8"]),
      ...products.map((product) => [`/product/${encodeURIComponent(product.slug)}`, product.updated_at, "weekly", "0.9"]),
    ];
    res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(([path,date,frequency,priority]) => `<url><loc>${xml(website + path)}</loc><lastmod>${new Date(date || Date.now()).toISOString()}</lastmod><changefreq>${frequency}</changefreq><priority>${priority}</priority></url>`).join("")}</urlset>`);
  } catch (error) { next(error); }
});

app.use((req, res) => res.status(404).json({ error: "API route not found" }));
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error:"That image is larger than 2 MB. Smaller valid images can still be uploaded separately." });
  if (err.expose && err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res
    .status(err.code === "ER_DUP_ENTRY" ? 409 : 500)
    .json({
      error: prod ? "Something went wrong. Please try again." : err.message,
    });
});
export default app;

if (process.env.UNIFORM_KINGS_PASSENGER !== "1") {
  app.listen(+(process.env.PORT || 3001), () =>
    console.log(
      `Uniform Kings API: http://localhost:${process.env.PORT || 3001}`,
    ),
  );
}
