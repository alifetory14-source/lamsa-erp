// إدارة حسابات المستخدمين: الإنشاء وتغيير اسم المستخدم وكلمة المرور والحذف. لا يعمل إلا لمن له صلاحية تعديل "الإعدادات والمستخدمون".
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const DOMAIN = "@user.lamsa-erp.invalid"; // نطاق لا يستقبل بريداً
const validName = (u: string) => /^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/.test(u) && !u.includes("..");
const BAD_NAME = "اسم المستخدم 3 خانات على الأقل، حروف إنجليزية أو أرقام بدون مسافات";
const taken = (m: string) => /already|exists|registered/i.test(m);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "طلب غير صحيح" });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
    const svc = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, noSession);
    const { data: who } = await svc.auth.getUser(token);
    if (!who?.user) return reply(401, { error: "انتهت الجلسة، سجّل الدخول من جديد" });

    const { data: me } = await svc.from("profiles").select("role_code,is_active").eq("id", who.user.id).maybeSingle();
    const { data: perm } = me?.is_active && me.role_code
      ? await svc.from("role_permissions").select("can_edit").eq("role_code", me.role_code).eq("module_code", "settings").maybeSingle()
      : { data: null };
    if (!perm?.can_edit) return reply(403, { error: "ليس لديك صلاحية لهذه العملية" });

    const b = await req.json().catch(() => ({}));
    // التعديل والحذف يُنفذان بصلاحية المدير نفسه حتى يظهر اسمه في سجل التدقيق
    const asMe = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { ...noSession, global: { headers: { Authorization: `Bearer ${token}` } } });
    const id = String(b.id ?? "");
    if (b.action !== "create" && !/^[0-9a-f-]{36}$/i.test(id)) return reply(400, { error: "المستخدم غير موجود" });

    if (b.action === "rename") {
      const username = String(b.username ?? "").trim().toLowerCase();
      if (!validName(username)) return reply(400, { error: BAD_NAME });
      const { data: old } = await svc.from("profiles").select("email").eq("id", id).maybeSingle();
      if (!old) return reply(404, { error: "المستخدم غير موجود" });
      const email = username + DOMAIN;
      const { error } = await svc.auth.admin.updateUserById(id, { email, email_confirm: true });
      if (error) return reply(400, { error: taken(error.message) ? "اسم المستخدم مستعمل، اختر غيره" : "تعذر تغيير اسم المستخدم" });
      const { error: e2 } = await svc.from("profiles").update({ email }).eq("id", id);
      if (e2) return reply(500, { error: "تغيّر اسم المستخدم لكن لم يتحدث في القائمة، حاول من جديد" });
      await svc.from("audit_log").insert({ user_id: who.user.id, table_name: "profiles", row_key: id, action: "UPDATE", old_data: { email: old.email }, new_data: { email } });
      return reply(200, { ok: true });
    }
    if (b.action === "delete") {
      const { error } = await asMe.rpc("delete_user_profile", { p_id: id });
      if (error) return reply(400, { error: /[\u0600-\u06FF]/.test(error.message) ? error.message : "تعذر حذف المستخدم" });
      const { error: e2 } = await svc.auth.admin.deleteUser(id);
      if (e2) return reply(500, { error: "أُلغيت صلاحياته، لكن لم يُحذف حساب الدخول بالكامل. اسم المستخدم يبقى محجوزاً" });
      return reply(200, { ok: true });
    }

    const password = typeof b.password === "string" ? b.password : "";
    if (password.length < 10 || password.length > 72) return reply(400, { error: "كلمة المرور لا تقل عن 10 خانات" });

    if (b.action === "create") {
      const username = String(b.username ?? "").trim().toLowerCase();
      const email = username + DOMAIN;
      const full_name = String(b.full_name ?? "").trim();
      const role_code = String(b.role_code ?? "");
      if (!validName(username)) return reply(400, { error: BAD_NAME });
      if (!full_name) return reply(400, { error: "الاسم مطلوب" });
      const { data: role } = await svc.from("roles").select("code").eq("code", role_code).maybeSingle();
      if (!role) return reply(400, { error: "اختر دوراً للمستخدم" });
      const { data: made, error } = await svc.auth.admin.createUser({
        email, password, email_confirm: true, user_metadata: { full_name, must_change_password: true },
      });
      if (error) return reply(400, { error: taken(error.message) ? "اسم المستخدم مستعمل، اختر غيره" : "تعذر إنشاء الحساب" });
      const { data: up, error: e2 } = await asMe.from("profiles").update({ role_code, is_active: true }).eq("id", made.user.id).select("id");
      if (e2 || !up?.length) return reply(500, { error: "أُنشئ الحساب لكنه موقوف. فعّله وحدد دوره من قائمة المستخدمين" });
      return reply(200, { id: made.user.id });
    }
    if (b.action === "reset_password") {
      const { data: target } = await svc.auth.admin.getUserById(id);
      if (!target?.user) return reply(404, { error: "المستخدم غير موجود" });
      const { error } = await svc.auth.admin.updateUserById(id, { password, user_metadata: { ...target.user.user_metadata, must_change_password: true } });
      if (error) return reply(400, { error: "تعذر تغيير كلمة المرور" });
      await svc.from("audit_log").insert({ user_id: who.user.id, table_name: "profiles", row_key: id, action: "RESET_PASSWORD" });
      return reply(200, { ok: true });
    }
    return reply(400, { error: "طلب غير معروف" });
  } catch (_) {
    return reply(500, { error: "حدث خطأ في الخادم، حاول مرة ثانية" });
  }
});
