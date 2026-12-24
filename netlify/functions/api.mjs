import { createHash } from "node:crypto";

export const config = { path: "/api/*" };

const TAG = "wallx8k";

export default async (req) => {
  const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret, ADMIN_PASSWORD: pass } = process.env;
  const json = (d, s = 200, extra = {}) =>
    new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });

  if (!cloud || !key || !secret) return json({ error: "Cloudinary env vars are missing" }, 500);

  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\/?/, "");
  const isAdmin = !!pass && req.headers.get("x-admin-password") === pass;
  const basic = "Basic " + Buffer.from(key + ":" + secret).toString("base64");
  const clean = (v, n) => String(v || "").replace(/[|=\\&]/g, "").trim().slice(0, n);

  try {
    if (req.method === "GET" && path === "list") {
      const r = await fetch(
        `https://api.cloudinary.com/v1_1/${cloud}/resources/image/tags/${TAG}?context=true&max_results=500`,
        { headers: { Authorization: basic } }
      );
      if (!r.ok) return json([], 200);
      const data = await r.json();
      const items = (data.resources || [])
        .map((x) => {
          const c = (x.context && x.context.custom) || {};
          return {
            id: x.public_id,
            name: c.name || "Wallpaper",
            cat: c.cat || "Abstract",
            w: x.width,
            h: x.height,
            t: Date.parse(x.created_at) || 0,
            full: x.secure_url,
            thumb: x.secure_url.replace("/upload/", "/upload/c_limit,w_520,q_auto,f_auto/"),
          };
        })
        .sort((a, b) => b.t - a.t);
      return json(items, 200, { "netlify-cdn-cache-control": "public, s-maxage=60, stale-while-revalidate=300" });
    }

    if (req.method === "POST" && path === "login") {
      return isAdmin ? json({ ok: true }) : json({ error: "unauthorized" }, 401);
    }

    if (req.method === "POST" && path === "sign") {
      if (!isAdmin) return json({ error: "unauthorized" }, 401);
      const body = await req.json();
      const name = clean(body.name, 40) || "Wallpaper";
      const cat = clean(body.cat, 24) || "Abstract";
      const context = `name=${name}|cat=${cat}`;
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = createHash("sha1")
        .update(`context=${context}&tags=${TAG}&timestamp=${timestamp}${secret}`)
        .digest("hex");
      return json({ cloud, key, timestamp, signature, context, tags: TAG });
    }

    if (req.method === "POST" && path === "update") {
      if (!isAdmin) return json({ error: "unauthorized" }, 401);
      const body = await req.json();
      const id = String(body.id || "");
      if (!id) return json({ error: "bad id" }, 400);
      const context = `name=${clean(body.name, 40) || "Wallpaper"}|cat=${clean(body.cat, 24) || "Abstract"}`;
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = createHash("sha1")
        .update(`command=add&context=${context}&public_ids=${id}&timestamp=${timestamp}${secret}`)
        .digest("hex");
      const form = new URLSearchParams({ command: "add", context, public_ids: id, timestamp: String(timestamp), api_key: key, signature });
      const r = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/context`, { method: "POST", body: form });
      return r.ok ? json({ ok: true }) : json({ error: "update failed" }, 502);
    }

    if (req.method === "DELETE" && path === "wall") {
      if (!isAdmin) return json({ error: "unauthorized" }, 401);
      const id = url.searchParams.get("id");
      if (!id) return json({ error: "bad id" }, 400);
      const q = new URLSearchParams();
      q.append("public_ids[]", id);
      const r = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/resources/image/upload?${q}`, {
        method: "DELETE",
        headers: { Authorization: basic },
      });
      return r.ok ? json({ ok: true }) : json({ error: "delete failed" }, 502);
    }

    return json({ error: "not found" }, 404);
  } catch (e) {
    return json({ error: "server error" }, 500);
  }
};
