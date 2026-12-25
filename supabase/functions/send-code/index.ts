// E-mail verification for the signed-in user.
//   { action: "request", email }  sends a 6-digit code
//   { action: "verify", code }    checks it and stores the verified address
import nodemailer from "npm:nodemailer@6.9.16";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } });
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: auth } = await admin.auth.getUser(token);
    if (!auth?.user) return reply({ error: "not_authenticated" }, 401);
    const body = await req.json().catch(() => ({}));

    if (body.action === "verify") {
      const { data, error } = await admin.rpc("verify_email_code",
        { p_user: auth.user.id, p_code: String(body.code ?? "").trim() });
      if (error) throw error;
      return data === "ok" ? reply({ ok: true }) : reply({ error: data }, 400);
    }
    if (body.action !== "request") return reply({ error: "bad_request" }, 400);

    const user = Deno.env.get("SMTP_USER")?.trim();
    const pass = Deno.env.get("SMTP_PASS")?.replace(/\s+/g, "");
    if (!user || !pass) throw new Error("missing_secrets");
    const { data, error } = await admin.rpc("issue_email_code",
      { p_user: auth.user.id, p_email: String(body.email ?? "") });
    if (error) throw error;
    if (data.error) return reply({ error: data.error }, data.error === "invalid_email" ? 400 : 429);

    const transport = nodemailer.createTransport({
      host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass },
      connectionTimeout: 10000, socketTimeout: 15000,
    });
    await transport.sendMail({
      from: `"Course Together" <${user}>`,
      to: data.email,
      subject: "کد تأیید Course Together",
      text: `کد تأیید شما: ${data.code}\nاین کد ۱۰ دقیقه اعتبار دارد.`,
      html: `<div dir="rtl" style="font-family:Tahoma,sans-serif;max-width:420px;margin:auto;padding:24px;background:#10182b;color:#eef;border-radius:12px;text-align:center">
<h2 style="color:#f2a541">Course Together</h2><p>کد تأیید ایمیل شما:</p>
<p dir="ltr" style="font-size:32px;letter-spacing:8px;font-weight:bold">${data.code}</p>
<p style="font-size:13px;color:#aab">این کد ۱۰ دقیقه اعتبار دارد. اگر شما درخواست نداده‌اید، این ایمیل را نادیده بگیرید.</p></div>`,
    });
    return reply({ ok: true });
  } catch (e) {
    console.error("send-code failed", (e as { code?: string; message?: string }).code ?? (e as Error).message);
    return reply({ error: "server_error" }, 500);
  }
});
