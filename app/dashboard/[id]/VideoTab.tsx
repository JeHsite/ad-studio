"use client";

import { getJson, LoadFail } from "../../_brand/load";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { AssetInfo } from "@/lib/db/repo";
import type { VideoProject } from "@/lib/db/video-repo";
import { Icon } from "../../_brand/Icon";

interface VideoData {
  projects: VideoProject[];
  formats: { key: string; name: string; description: string }[];
  media: AssetInfo[];
  ai: { allowed: boolean; used: number; quota: number };
  providers: { tts: boolean; fal: boolean; claude: boolean };
  learned: string;
}

const STATUS: Record<string, string> = { draft: "טיוטה", rendering: "ברינדור…", ready: "מוכן", approved: "מאושר ✓", failed: "נכשל" };

/** מעלה קובץ בחלקים של 3.5MB (המגבלה של Vercel לבקשה היא 4.5MB) */
export async function uploadFile(businessId: string, file: File, onProgress?: (p: number) => void): Promise<string> {
  const init = await fetch("/api/admin/uploads", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ business_id: businessId, filename: file.name, mime: file.type || "video/mp4", size: file.size }),
  }).then((r) => r.json());
  if (init.error) throw new Error(init.error);
  const step = init.chunk_bytes as number;
  for (let off = 0; off < file.size; off += step) {
    const r = await fetch(`/api/admin/uploads/${init.upload_id}`, { method: "PUT", body: file.slice(off, off + step) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "ההעלאה נכשלה");
    onProgress?.(Math.min(1, (off + step) / file.size));
  }
  const done = await fetch(`/api/admin/uploads/${init.upload_id}`, { method: "POST" }).then((r) => r.json());
  if (done.error) throw new Error(done.error);
  return done.asset_id as string;
}

export function MediaThumb({ a, selected, onClick }: { a: AssetInfo; selected?: boolean; onClick?: () => void }) {
  const isVideo = a.mime.startsWith("video/");
  const thumb = isVideo ? (a.meta.poster_asset_id as string | undefined) : a.id;
  return (
    <button type="button" className={`media ${selected ? "sel" : ""}`} onClick={onClick} title={String(a.meta.caption ?? a.meta.filename ?? a.id)}>
      {thumb ? <img src={`/api/files/${thumb}`} alt="" /> : <span className="ph">🎞️</span>}
      {isVideo && <span className="dur">{Number(a.meta.duration ?? 0).toFixed(0)}״{a.meta.ai ? " · AI" : ""}</span>}
    </button>
  );
}

export function VideoTab({ businessId }: { businessId: string }) {
  const [d, setD] = useState<VideoData | null>(null);
  const [form, setForm] = useState({ idea: "", format: "product", aspect: "9:16", reference_url: "", voiceover: false, music: true, captions: true, ai_clips: 0 });
  const [picked, setPicked] = useState<string[]>([]);
  // הגעה מהסטודיו עם פורמט מוכן (?vformat=before_after&vaspect=9:16): בוחרים אותו וגוללים לטופס
  useEffect(() => {
    const sp = new URLSearchParams(location.search);
    const f = sp.get("vformat");
    const a = sp.get("vaspect");
    if (!f && !a) return;
    setForm((x) => ({ ...x, ...(f ? { format: f } : {}), ...(a && ["9:16", "4:5", "1:1"].includes(a) ? { aspect: a } : {}) }));
    setTimeout(() => {
      document.getElementById("new-video")?.scrollIntoView({ behavior: "smooth", block: "start" });
      document.getElementById(sp.get("vref") ? "v-ref" : "v-idea")?.focus({ preventScroll: true });
    }, 900);
  }, []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const load = useCallback(() => getJson<VideoData>(`/api/admin/videos?business_id=${businessId}`).then((x) => (setD(x), setLoadErr(null))).catch((e: Error) => setLoadErr(e.message)), [businessId]);
  useEffect(() => {
    load();
  }, [load]);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    try {
      for (const [i, f] of [...files].entries()) {
        const id = await uploadFile(businessId, f, (p) => setBusy(`מעלה ${i + 1}/${files.length}… ${Math.round(p * 100)}%`));
        setPicked((x) => [...x, id]);
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(null);
  }

  async function create(mode: "auto" | "blank", render: boolean) {
    if (!form.idea.trim()) return setError("כתבו במשפט מה הסרטון צריך להשיג");
    setError(null);
    setBusy(render ? "מתכנן ומרנדר… (חצי דקה עד 3 דקות)" : "מתכנן את הסרטון…");
    const r = await fetch("/api/admin/videos", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ business_id: businessId, ...form, reference_url: form.reference_url || undefined, asset_ids: picked, mode, render }),
    }).then((x) => x.json());
    setBusy(null);
    if (r.error) return setError(r.error);
    window.location.href = `/dashboard/${businessId}/video/${r.project.id}`;
  }

  if (!d) return loadErr ? <LoadFail title="לא הצלחתי לטעון את הסרטונים" msg={loadErr} onRetry={() => (setLoadErr(null), load())} /> : <p className="muted">טוען…</p>;
  const aiLeft = d.ai.allowed ? Math.max(0, d.ai.quota - d.ai.used) : 0;

  return (
    <>
      <div className="card">
        <h2>סרטון חדש</h2>
        <div className="vform">
          <div>
            <label className="f" htmlFor="v-idea">הרעיון: מה הסרטון צריך להשיג?</label>
            <textarea id="v-idea" value={form.idea} placeholder="למשל: להציג את קולקציית הטבעות החדשה לקראת החגים, עם 15% הנחה" onChange={(e) => setForm({ ...form, idea: e.target.value })} />
            <label className="f" style={{ marginTop: 12 }}>פורמט</label>
            <div className="formats">
              {d.formats.map((f) => (
                <button type="button" key={f.key} className={`fmt ${form.format === f.key ? "sel" : ""}`} onClick={() => setForm({ ...form, format: f.key })}>
                  <b>{f.name}</b>
                  <span>{f.description}</span>
                </button>
              ))}
            </div>
            <label className="f" htmlFor="v-ref" style={{ marginTop: 12 }}>סרטון השראה (רשות): קישור לסרטון שאוהבים, מעתיקים ממנו מבנה וקצב</label>
            <input id="v-ref" type="url" dir="ltr" placeholder="https://…" value={form.reference_url} onChange={(e) => setForm({ ...form, reference_url: e.target.value })} />
          </div>
          <div>
            <label className="f">חומרים (סרטונים ותמונות של העסק). לא בוחרים = הכי עדכניים</label>
            <div className="mediagrid">
              {d.media.map((a) => (
                <MediaThumb key={a.id} a={a} selected={picked.includes(a.id)} onClick={() => setPicked((x) => (x.includes(a.id) ? x.filter((y) => y !== a.id) : [...x, a.id]))} />
              ))}
              <label className="media add">
                <input type="file" accept="video/*,image/*" multiple hidden onChange={(e) => upload(e.target.files)} />
                <span>＋ העלאה</span>
              </label>
            </div>
            <div className="row" style={{ marginTop: 12, flexWrap: "wrap", gap: 14 }}>
              <label className="f" style={{ margin: 0 }}>
                גודל{" "}
                <select value={form.aspect} onChange={(e) => setForm({ ...form, aspect: e.target.value })} style={{ width: "auto" }}>
                  <option value="9:16">9:16 רילס/טיקטוק</option>
                  <option value="4:5">4:5 פיד</option>
                  <option value="1:1">1:1 ריבוע</option>
                </select>
              </label>
              <label className="tog"><input type="checkbox" checked={form.music} onChange={(e) => setForm({ ...form, music: e.target.checked })} /> מוזיקה</label>
              <label className="tog"><input type="checkbox" checked={form.voiceover} onChange={(e) => setForm({ ...form, voiceover: e.target.checked })} /> קריינות</label>
              <label className="tog"><input type="checkbox" checked={form.captions} onChange={(e) => setForm({ ...form, captions: e.target.checked })} /> כתוביות</label>
              <label className="f" style={{ margin: 0 }} title={d.ai.allowed ? `נשארו ${aiLeft} החודש` : "פרימיום בלבד"}>
                קטעי AI{" "}
                <select value={form.ai_clips} disabled={!aiLeft} onChange={(e) => setForm({ ...form, ai_clips: Number(e.target.value) })} style={{ width: "auto" }}>
                  {[0, 1, 2, 3, 4].filter((n) => n <= aiLeft).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>{" "}
                <span className="muted">{d.ai.allowed ? `(${aiLeft}/${d.ai.quota} החודש)` : "(פרימיום)"}</span>
              </label>
            </div>
            {(!d.providers.tts || !d.providers.fal || !d.providers.claude) && (
              <p className="small muted">
                {!d.providers.claude && "בלי ANTHROPIC_API_KEY התכנון בסיסי. "}
                {!d.providers.fal && "בלי FAL_KEY: בלי מוזיקה, כתוביות וקטעי AI. "}
                {!d.providers.tts && form.voiceover && "בלי ELEVENLABS_API_KEY: בלי קריינות."}
              </p>
            )}
          </div>
        </div>
        {error && <div className="err">{error}</div>}
        <div className="row" style={{ gap: 8, marginTop: 14, flexWrap: "wrap" }}>
          <button disabled={!!busy} onClick={() => create("auto", true)}><Icon name="spark" size={15} /> תכנון ורינדור</button>
          <button className="ghost" disabled={!!busy} onClick={() => create("auto", false)}>תכנון לעריכה</button>
          <button className="ghost" disabled={!!busy} onClick={() => create("blank", false)}>תבנית ריקה</button>
          {busy && <span className="small muted"><span className="spinner" /> {busy}</span>}
        </div>
        {d.learned && <p className="why small" style={{ marginBottom: 0 }}><b>מה למדתי על העסק:</b> {d.learned}</p>}
      </div>

      <div className="card">
        <h2>סרטונים ({d.projects.length})</h2>
        {!d.projects.length && <p className="muted">עוד אין סרטונים. אפשר ליצור כאן, או שבעל העסק יבקש מהסוכן בוואטסאפ.</p>}
        <div className="vlist">
          {d.projects.map((p) => {
            const perf = p.perf as { hook_rate?: number; hold_rate?: number } | null;
            return (
              <Link key={p.id} href={`/dashboard/${businessId}/video/${p.id}`} className="vcard">
                {p.poster_asset_id ? <img src={`/api/files/${p.poster_asset_id}`} alt="" /> : <span className="ph"><Icon name="video" size={26} /></span>}
                <div>
                  <b>{p.title}</b>
                  <span className={`chip ${p.status === "approved" || p.status === "ready" ? "ok" : p.status === "failed" ? "no" : ""}`}>{STATUS[p.status] ?? p.status}</span>
                  <span className="small muted">{p.spec.aspect} · {p.spec.scenes.length} סצנות{p.variant_of ? " · פתיח ב׳" : ""}</span>
                  {perf?.hook_rate != null && <span className="small">עצרו על הפתיח {Math.round(perf.hook_rate * 100)}% · עד הסוף {Math.round((perf.hold_rate ?? 0) * 100)}%</span>}
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </>
  );
}
