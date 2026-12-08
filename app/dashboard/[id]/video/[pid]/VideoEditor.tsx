"use client";

import { getJson, LoadFail } from "../../../../_brand/load";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AssetInfo } from "@/lib/db/repo";
import type { VideoProject } from "@/lib/db/video-repo";
import type { QaReport } from "@/lib/video/qa";
import { timeline, type Scene, type SceneKind, type VideoSpec } from "@/lib/video/spec";
import { MediaThumb, uploadFile } from "../../VideoTab";
import { Icon } from "../../../../_brand/Icon";

const KIND: Record<SceneKind, string> = { clip: "סרטון", image: "תמונה", ai: "קטע AI", title: "כותרת", end: "סיום" };
const MOODS: Record<string, string> = { energetic: "אנרגטית", calm: "רגועה", luxury: "יוקרתית", happy: "שמחה", emotional: "מרגשת", none: "בלי מוזיקה" };
const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

type Tool = "media" | "text" | "scene" | "audio" | "style" | "saar";
const TOOLS: { id: Tool; icon: string; label: string }[] = [
  { id: "media", icon: "image", label: "מדיה" },
  { id: "text", icon: "type", label: "טקסט" },
  { id: "scene", icon: "scissors", label: "סצנה" },
  { id: "audio", icon: "music", label: "אודיו" },
  { id: "style", icon: "palette", label: "סגנון" },
  { id: "saar", icon: "spark", label: "סער" },
];
const thumbOf = (a?: AssetInfo) => (a ? (a.mime.startsWith("video/") ? (a.meta.poster_asset_id as string | undefined) : a.id) : undefined);

export function VideoEditor({ businessId, projectId }: { businessId: string; projectId: string }) {
  const [project, setProject] = useState<VideoProject | null>(null);
  const [spec, setSpec] = useState<VideoSpec | null>(null);
  const [media, setMedia] = useState<AssetInfo[]>([]);
  const [sel, setSel] = useState(0);
  const [saving, setSaving] = useState<"idle" | "dirty" | "saving" | "saved">("idle");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [critic, setCritic] = useState(true);
  const [frameV, setFrameV] = useState(0);
  const [picker, setPicker] = useState(false);
  const [tool, setTool] = useState<Tool>("text");
  const [dropAt, setDropAt] = useState<number | null>(null);
  const drag = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clipRef = useRef<HTMLVideoElement | null>(null);

  const [bootErr, setBootErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    let p: { project?: VideoProject }, v: { media?: AssetInfo[] };
    try {
      [p, v] = await Promise.all([getJson<{ project?: VideoProject }>(`/api/admin/videos/${projectId}`), getJson<{ media?: AssetInfo[] }>(`/api/admin/videos?business_id=${businessId}`)]);
      setBootErr(null);
    } catch (e) {
      return setBootErr(e instanceof Error ? e.message : "שגיאה");
    }
    if (p.project) {
      setProject(p.project);
      setSpec(p.project.spec);
    }
    setMedia(v.media ?? []);
  }, [businessId, projectId]);
  useEffect(() => {
    load();
  }, [load]);

  /** שמירה אוטומטית שנייה אחרי השינוי האחרון */
  const save = useCallback(
    async (next: VideoSpec) => {
      setSaving("saving");
      const r = await fetch(`/api/admin/videos/${projectId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ spec: next }) }).then((x) => x.json());
      if (r.error) {
        setMsg({ text: r.error, bad: true });
        setSaving("dirty");
        return;
      }
      setProject(r.project);
      setSpec(r.project.spec);
      setSaving("saved");
      setFrameV((v) => v + 1);
      if (r.issues?.length) setMsg({ text: r.issues.join(" · ") });
    },
    [projectId],
  );
  const update = (fn: (s: VideoSpec) => void) => {
    if (!spec) return;
    const next = structuredClone(spec);
    fn(next);
    setSpec(next);
    setSaving("dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => save(next), 900);
  };
  const flush = async () => {
    if (timer.current) clearTimeout(timer.current);
    if (saving === "dirty" && spec) await save(spec);
  };

  const tl = useMemo(() => (spec ? timeline(spec) : null), [spec]);

  // קיצורי מקלדת: חיצים בין סצנות, Delete מחיקה, Ctrl+D שכפול, Ctrl+Z ביטול, Ctrl+Enter רינדור
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    const h = (e: KeyboardEvent) => keys.current(e);
    addEventListener("keydown", h);
    return () => removeEventListener("keydown", h);
  }, []);
  if (!spec || !project || !tl)
    return <main className="wrap">{bootErr ? <LoadFail title="לא הצלחתי לפתוח את הסרטון" msg={bootErr} onRetry={() => load()} /> : <p className="muted">טוען…</p>}</main>;
  const scene = spec.scenes[Math.min(sel, spec.scenes.length - 1)];
  const asset = scene?.asset_id ? media.find((m) => m.id === scene.asset_id) : undefined;
  const setScene = (patch: Partial<Scene>) => update((s) => Object.assign(s.scenes[sel], patch));
  const qa = project.qa as QaReport | null;
  const outdated = project.status === "draft" && !!project.output_asset_id;

  async function action(a: "render" | "undo" | "approve" | "send") {
    await flush();
    setMsg(null);
    setBusy(a === "render" ? "מרנדר… (חצי דקה עד 3 דקות עם קטעי AI)" : "רגע…");
    let r: { error?: string; project?: VideoProject; status?: string; message?: string; warnings?: string[]; template?: boolean };
    try {
      r = await getJson(`/api/admin/videos/${projectId}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: a, critic }) });
    } catch (e) {
      setBusy(null);
      return setMsg({ text: e instanceof Error ? e.message : "הפעולה נכשלה", bad: true });
    }
    setBusy(null);
    if (r.error) return setMsg({ text: r.error, bad: true });
    if (r.project) {
      setProject(r.project);
      setSpec(r.project.spec);
      setFrameV((v) => v + 1);
    }
    if (a === "render") setMsg({ text: r.status === "ready" ? `✓ ${r.message ?? "מוכן"}${r.warnings?.length ? ` · ${r.warnings[0]}` : ""}` : (r.message ?? "הייצוא נכשל"), bad: r.status === "failed" });
    if (a === "send") setMsg({ text: r.template ? "בעל העסק מחוץ לחלון 24 השעות: נשלחה הודעה שהסרטון מוכן" : "✓ נשלח לבעל העסק בוואטסאפ" });
    if (a === "approve") setMsg({ text: "✓ מאושר. אפשר להשתמש בו בקמפיין" });
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= spec!.scenes.length || from === to) return;
    update((s) => {
      const [x] = s.scenes.splice(from, 1);
      s.scenes.splice(to, 0, x);
    });
    setSel(to);
  }

  async function uploadAndUse(files: FileList | null) {
    if (!files?.[0]) return;
    try {
      setBusy("מעלה…");
      const id = await uploadFile(businessId, files[0], (p) => setBusy(`מעלה… ${Math.round(p * 100)}%`));
      const v = await fetch(`/api/admin/videos?business_id=${businessId}`).then((r) => r.json());
      setMedia(v.media ?? []);
      const a = (v.media as AssetInfo[]).find((m) => m.id === id);
      setScene({ asset_id: id, kind: a?.mime.startsWith("video/") ? "clip" : "image", trim_start: undefined, trim_end: undefined });
      setPicker(false);
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : String(e), bad: true });
    }
    setBusy(null);
  }

  const clipLen = asset ? Number(asset.meta.duration ?? 0) : 0;
  const n = spec.scenes.length;
  const removeScene = () => {
    if (n < 2) return;
    update((s) => s.scenes.splice(sel, 1));
    setSel(Math.max(0, sel - 1));
  };
  const duplicate = () => {
    update((s) => s.scenes.splice(sel + 1, 0, { ...structuredClone(scene), id: newId() }));
    setSel(sel + 1);
  };
  const addSceneWith = (m?: AssetInfo) => {
    const at = Math.min(sel + 1, Math.max(0, n - (spec.scenes[n - 1]?.kind === "end" ? 1 : 0)));
    const sc: Scene = m
      ? { id: newId(), kind: m.mime.startsWith("video/") ? "clip" : "image", asset_id: m.id, duration: m.mime.startsWith("video/") ? Math.min(4, Number(m.meta.duration ?? 4)) : 2.5, text: "", text_style: "label", text_pos: "bottom", transition: "fade", motion: "zoom_in" }
      : { id: newId(), kind: "title", duration: 2.2, text: "", text_style: "bold", text_pos: "center", transition: "fade" };
    update((s) => s.scenes.splice(at, 0, sc));
    setSel(at);
    setTool(m ? "scene" : "text");
  };
  keys.current = (e: KeyboardEvent) => {
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === "Enter") (e.preventDefault(), action("render"));
    if (typing) return;
    if (e.key === "ArrowLeft") (e.preventDefault(), setSel((i) => Math.min(n - 1, i + 1)));
    if (e.key === "ArrowRight") (e.preventDefault(), setSel((i) => Math.max(0, i - 1)));
    if (e.key === "Delete" || e.key === "Backspace") (e.preventDefault(), removeScene());
    if (mod && e.key.toLowerCase() === "d") (e.preventDefault(), duplicate());
    if (mod && e.key.toLowerCase() === "z") (e.preventDefault(), action("undo"));
  };
  const showRendered = !!project.output_asset_id && !outdated && project.status !== "rendering";
  const ticks = Array.from({ length: Math.floor(tl.total) + 1 }, (_, i) => i).filter((i) => i % (tl.total > 30 ? 5 : tl.total > 12 ? 2 : 1) === 0);
  const saar = (t: string) => dispatchEvent(new CustomEvent("saar:open", { detail: { text: t } }));

  return (
    <main className="studio-ed video">
      <header className="ed-top">
        <Link href={`/dashboard/${businessId}#create`} className="ed-back" aria-label="לכל היצירות">→</Link>
        <input
          className="ed-title-input"
          aria-label="שם הסרטון"
          defaultValue={project.title}
          onBlur={(e) => e.target.value !== project.title && fetch(`/api/admin/videos/${projectId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: e.target.value }) })}
        />
        <span className="ed-meta">
          {tl.total.toFixed(1)} שנ׳ · {n} סצנות · {saving === "saving" ? "שומר…" : saving === "dirty" ? "לא נשמר" : saving === "saved" ? "נשמר ✓" : ""}
        </span>
        <div className="ed-sizes" role="group" aria-label="גודל">
          {(["9:16", "4:5", "1:1"] as VideoSpec["aspect"][]).map((a) => (
            <button key={a} type="button" className={spec.aspect === a ? "on" : ""} onClick={() => update((s) => (s.aspect = a))}>
              <span className={`ed-ar a${a.replace(":", "x")}`} aria-hidden />
              {a}
            </button>
          ))}
        </div>
        <div className="ed-actions">
          <button type="button" className="ghost sm" disabled={!!busy || !project.history?.length} onClick={() => action("undo")} title="ביטול (Ctrl+Z)">↶</button>
          <button type="button" className="ghost sm" disabled={!!busy || !showRendered} onClick={() => action("send")} title="שליחה לבעל העסק בוואטסאפ">📱 לבעל העסק</button>
          <button type="button" className="ghost sm" disabled={!!busy || !showRendered} onClick={() => saar(`תפרסם את הסרטון "${project.title}" (video_asset_id: ${project.output_asset_id}) ב`)} title="סער מכין פוסט ושולח לאישור"><Icon name="megaphone" size={15} /> פרסום</button>
          <button type="button" className="sm ed-primary" disabled={!!busy} onClick={() => action("render")} title="Ctrl+Enter"><Icon name="video" size={15} /> {project.output_asset_id ? (outdated ? "ייצוא מחדש" : "ייצוא שוב") : "ייצוא"}</button>
        </div>
      </header>

      <div className="ed-body">
        <nav className="ed-rail" aria-label="כלים">
          {TOOLS.map((t) => (
            <button key={t.id} type="button" className={tool === t.id ? "on" : ""} onClick={() => setTool(t.id)} aria-pressed={tool === t.id}>
              <span aria-hidden><Icon name={t.icon} size={20} /></span>
              {t.label}
            </button>
          ))}
        </nav>

        <aside className="ed-panel">
          {tool === "media" && (
            <>
              <h3>מדיה</h3>
              <p className="small muted">לחיצה מחליפה את החומר בסצנה {sel + 1}. ＋ מוסיף סצנה חדשה.</p>
              <label className="btn-file sm" style={{ justifySelf: "start" }}>
                <input type="file" accept="video/*,image/*" hidden onChange={(e) => uploadAndUse(e.target.files)} />
                העלאה מהמחשב / מהטלפון
              </label>
              <div className="ed-grid">
                {media.map((m) => (
                  <div key={m.id} style={{ position: "relative" }}>
                    <MediaThumb
                      a={m}
                      selected={m.id === scene?.asset_id}
                      onClick={() => setScene({ asset_id: m.id, kind: scene?.kind === "ai" ? "ai" : m.mime.startsWith("video/") ? "clip" : "image", trim_start: undefined, trim_end: undefined, captions: undefined, ai_status: undefined, ai_request: undefined })}
                    />
                    <button type="button" className="ed-plus" title="כסצנה חדשה" onClick={() => addSceneWith(m)}>＋</button>
                  </div>
                ))}
              </div>
            </>
          )}

          {tool === "text" && scene && (
            <>
              <h3>טקסט · סצנה {sel + 1}</h3>
              <label className="f">{scene.kind === "end" ? "משפט סיום" : "טקסט על המסך"}
                <textarea rows={3} value={scene.text ?? ""} maxLength={140} placeholder="משפט קצר וחזק" onChange={(e) => setScene({ text: e.target.value })} />
              </label>
              {scene.kind === "end" ? (
                <label className="f">כפתור
                  <input type="text" value={scene.cta ?? ""} placeholder="כתבו לנו בוואטסאפ" onChange={(e) => setScene({ cta: e.target.value })} />
                </label>
              ) : (
                <>
                  <p className="ed-sub">סגנון</p>
                  <div className="ed-seg">
                    {([["bold", "גדול"], ["label", "תווית"], ["subtle", "עדין"]] as const).map(([v, l]) => (
                      <button key={v} type="button" className={(scene.text_style ?? "label") === v ? "on" : ""} onClick={() => setScene({ text_style: v })}>{l}</button>
                    ))}
                  </div>
                  <p className="ed-sub">מיקום</p>
                  <div className="ed-seg">
                    {([["top", "למעלה"], ["center", "באמצע"], ["bottom", "למטה"]] as const).map(([v, l]) => (
                      <button key={v} type="button" className={(scene.text_pos ?? "bottom") === v ? "on" : ""} onClick={() => setScene({ text_pos: v })}>{l}</button>
                    ))}
                  </div>
                </>
              )}
              {spec.voiceover.enabled && (
                <label className="f">קריינות לסצנה
                  <input type="text" value={scene.voice ?? ""} placeholder="משפט אחד שהקריין אומר" onChange={(e) => setScene({ voice: e.target.value })} />
                </label>
              )}
            </>
          )}

          {tool === "scene" && scene && (
            <>
              <h3>סצנה {sel + 1}</h3>
              <div className="ed-seg">
                {(Object.entries(KIND) as [SceneKind, string][]).map(([k, v]) => (
                  <button key={k} type="button" className={scene.kind === k ? "on" : ""} onClick={() => setScene({ kind: k })}>{v}</button>
                ))}
              </div>
              <label className="f">משך: {scene.duration.toFixed(1)} שניות
                <input type="range" min={0.8} max={15} step={0.1} value={scene.duration} disabled={scene.kind === "clip" && !!clipLen} onChange={(e) => setScene({ duration: Number(e.target.value) })} />
              </label>
              {(scene.kind === "clip" || scene.kind === "image" || scene.kind === "ai") && (
                <div className="mediapick">
                  {asset ? <MediaThumb a={asset} /> : <span className="muted small">{scene.kind === "ai" ? "קטע AI מתיאור בלבד (או בחרו תמונת מוצר)" : "לא נבחר חומר"}</span>}
                  <button type="button" className="ghost sm" onClick={() => setTool("media")}>החלפה</button>
                </div>
              )}
              {scene.kind === "clip" && asset && clipLen > 0 && (
                <div className="trim">
                  <video ref={clipRef} src={`/api/files/${asset.id}#t=${scene.trim_start ?? 0}`} muted playsInline preload="metadata" />
                  <label className="f">התחלה: {(scene.trim_start ?? 0).toFixed(1)} שנ׳
                    <input type="range" min={0} max={Math.max(0, clipLen - 0.5)} step={0.1} value={scene.trim_start ?? 0}
                      onChange={(e) => {
                        const st = Number(e.target.value);
                        const en = Math.max(st + 0.5, Math.min(clipLen, scene.trim_end ?? st + scene.duration));
                        setScene({ trim_start: st, trim_end: en, duration: Math.round((en - st) * 10) / 10, captions: undefined });
                        if (clipRef.current) clipRef.current.currentTime = st;
                      }} />
                  </label>
                  <label className="f">סוף: {(scene.trim_end ?? clipLen).toFixed(1)} שנ׳ (מתוך {clipLen.toFixed(1)})
                    <input type="range" min={0.5} max={clipLen} step={0.1} value={scene.trim_end ?? Math.min(clipLen, (scene.trim_start ?? 0) + scene.duration)}
                      onChange={(e) => {
                        const en = Number(e.target.value);
                        const st = Math.min(scene.trim_start ?? 0, en - 0.5);
                        setScene({ trim_start: st, trim_end: en, duration: Math.round((en - st) * 10) / 10, captions: undefined });
                        if (clipRef.current) clipRef.current.currentTime = en;
                      }} />
                  </label>
                  <label className="tog small"><input type="checkbox" checked={!!scene.mute} onChange={(e) => setScene({ mute: e.target.checked })} /> להשתיק את הקול המקורי</label>
                </div>
              )}
              {scene.kind === "image" && (
                <>
                  <p className="ed-sub">תנועה</p>
                  <div className="ed-seg">
                    {([["zoom_in", "זום פנימה"], ["zoom_out", "זום החוצה"], ["pan", "הזזה"], ["none", "בלי"]] as const).map(([v, l]) => (
                      <button key={v} type="button" className={(scene.motion ?? "zoom_in") === v ? "on" : ""} onClick={() => setScene({ motion: v })}>{l}</button>
                    ))}
                  </div>
                </>
              )}
              {scene.kind === "ai" && (
                <label className="f">תיאור התנועה (באנגלית עדיף)
                  <input type="text" dir="ltr" value={scene.ai_prompt ?? ""} placeholder="slow cinematic push-in, soft morning light" onChange={(e) => setScene({ ai_prompt: e.target.value, ai_status: undefined, ai_request: undefined })} />
                  {scene.ai_status && <span className="small muted">מצב: {scene.ai_status === "ready" ? "מוכן ✓" : scene.ai_status === "pending" ? "בהכנה…" : `נכשל: ${scene.ai_error ?? ""}`}</span>}
                </label>
              )}
              {scene.kind !== "end" && (
                <>
                  <p className="ed-sub">מעבר לסצנה הבאה</p>
                  <div className="ed-seg">
                    {([["cut", "חיתוך"], ["fade", "דהייה"], ["slide", "החלקה"]] as const).map(([v, l]) => (
                      <button key={v} type="button" className={(scene.transition ?? "cut") === v ? "on" : ""} onClick={() => setScene({ transition: v })}>{l}</button>
                    ))}
                  </div>
                </>
              )}
              <div className="row" style={{ gap: 6 }}>
                <button type="button" className="ghost sm" onClick={duplicate}>⧉ שכפול</button>
                <button type="button" className="ghost sm" disabled={n < 2} onClick={removeScene}>מחיקה</button>
              </div>
            </>
          )}

          {tool === "audio" && (
            <>
              <h3>אודיו</h3>
              <p className="ed-sub">מוזיקה</p>
              <div className="ed-chips">
                {Object.entries(MOODS).map(([k, v]) => (
                  <button key={k} type="button" className={spec.music.mood === k ? "on" : ""} onClick={() => update((s) => { s.music.mood = k as VideoSpec["music"]["mood"]; s.music.asset_id = undefined; })}>{v}</button>
                ))}
              </div>
              <label className="f">עוצמת מוזיקה: {Math.round(spec.music.volume * 100)}%
                <input type="range" min={0} max={1} step={0.05} value={spec.music.volume} onChange={(e) => update((s) => (s.music.volume = Number(e.target.value)))} />
              </label>
              <p className="ed-sub">קריינות בעברית</p>
              <label className="tog small"><input type="checkbox" checked={spec.voiceover.enabled} onChange={(e) => update((s) => (s.voiceover.enabled = e.target.checked))} /> להוסיף קריינות</label>
              {spec.voiceover.enabled && (
                <div className="ed-seg">
                  {([["female", "קול נשי"], ["male", "קול גברי"]] as const).map(([v, l]) => (
                    <button key={v} type="button" className={spec.voiceover.voice === v ? "on" : ""} onClick={() => update((s) => { s.voiceover.voice = v; s.scenes.forEach((x) => (x.voice_asset_id = undefined)); })}>{l}</button>
                  ))}
                </div>
              )}
              {spec.voiceover.enabled && <p className="small muted">את המשפט של כל סצנה כותבים בכלי &quot;טקסט&quot;.</p>}
            </>
          )}

          {tool === "style" && (
            <>
              <h3>סגנון</h3>
              <p className="ed-sub">גופן</p>
              <div className="ed-chips">
                {(["Heebo", "Frank Ruhl Libre"] as const).map((f) => (
                  <button key={f} type="button" className={spec.font === f ? "on" : ""} style={{ fontFamily: f }} onClick={() => update((s) => (s.font = f))}>{f === "Heebo" ? "מודרני" : "קלאסי"}</button>
                ))}
              </div>
              <label className="tog small"><input type="checkbox" checked={spec.captions} onChange={(e) => update((s) => (s.captions = e.target.checked))} /> כתוביות אוטומטיות</label>
              <label className="tog small"><input type="checkbox" checked={spec.logo} onChange={(e) => update((s) => (s.logo = e.target.checked))} /> הלוגו של העסק בפינה</label>
              <label className="tog small"><input type="checkbox" checked={critic} onChange={(e) => setCritic(e.target.checked)} /> בדיקת איכות ותיקון אוטומטי בייצוא</label>
              {qa && (
                <div className="ed-qa">
                  <b>בדיקת איכות: {qa.critic?.score ?? qa.score}/100</b>
                  {qa.fixed?.map((f) => <div key={f}>· {f}</div>)}
                  {qa.critic?.applied?.map((f) => <div key={f}>· {f}</div>)}
                  {qa.critic?.notes?.map((f) => <div key={f}>· {f}</div>)}
                  {qa.advice?.map((f) => <div key={f}>· {f}</div>)}
                </div>
              )}
            </>
          )}

          {tool === "saar" && (
            <>
              <h3><Icon name="spark" size={16} /> סער</h3>
              <button type="button" className="sm" onClick={() => dispatchEvent(new CustomEvent("saar:open", { detail: {} }))}>💬 לפתוח שיחה עם סער</button>
              <p className="small muted">אפשר לבקש מסער שינויים במילים. לחיצה פותחת אותו עם הבקשה מוכנה.</p>
              <div className="ed-saar">
                {["תקצר את הסרטון ל-15 שניות", "תפתח עם המוצר כדי לעצור את הגלילה", "תחליף למוזיקה רגועה יותר", "תכין גרסה עם פתיח אחר לבדיקה (A/B)"].map((t) => (
                  <button key={t} type="button" onClick={() => saar(`בסרטון "${project.title}": ${t}`)}>{t}</button>
                ))}
              </div>
              <p className="ed-kbd">
                קיצורים: <kbd>←</kbd>/<kbd>→</kbd> מעבר בין סצנות · <kbd>Delete</kbd> מחיקה · <kbd>Ctrl</kbd>+<kbd>D</kbd> שכפול · <kbd>Ctrl</kbd>+<kbd>Z</kbd> ביטול · <kbd>Ctrl</kbd>+<kbd>Enter</kbd> ייצוא · <kbd>Ctrl</kbd>+<kbd>K</kbd> סער
              </p>
            </>
          )}
        </aside>

        <section className="ed-stage" aria-label="תצוגה">
          <div className="ed-canvas">
            {showRendered ? (
              <video key={project.output_asset_id} src={`/api/files/${project.output_asset_id}`} controls playsInline poster={project.poster_asset_id ? `/api/files/${project.poster_asset_id}` : undefined} />
            ) : (
              <img src={`/api/admin/videos/${projectId}/frame?scene=${sel}&v=${frameV}`} alt={`תצוגה של סצנה ${sel + 1}`} />
            )}
          </div>
          <div className="ed-status">
            {busy ? <><span className="spinner" /> {busy}</> : msg ? <span className={msg.bad ? "bad" : ""}>{msg.text}</span> : (
              <span className="muted">{showRendered ? "הסרטון המוכן" : `תצוגה של סצנה ${sel + 1}${outdated ? " · יש שינויים: לייצא מחדש" : ""}`}</span>
            )}
          </div>
        </section>
      </div>

      {/* ציר זמן: תמונות ממוזערות, רוחב לפי משך, גוררים לשינוי סדר */}
      <section className="ed-timeline" aria-label="ציר זמן">
        <div className="ed-tl-head">
          <b>ציר זמן</b>
          <span>סצנה {sel + 1} מתוך {n}</span>
          <button type="button" onClick={duplicate} title="Ctrl+D">⧉ שכפול</button>
          <button type="button" onClick={removeScene} disabled={n < 2} title="Delete">מחיקה</button>
          <button type="button" className="mv" onClick={() => move(sel, sel - 1)} disabled={sel === 0}>→ קודם</button>
          <button type="button" className="mv" onClick={() => move(sel, sel + 1)} disabled={sel === n - 1}>אחר כך ←</button>
        </div>
        <div className="ed-ruler" aria-hidden>
          {ticks.map((t) => (
            <span key={t} style={{ insetInlineStart: `${(t / Math.max(tl.total, 1)) * 100}%` }}>{t}״</span>
          ))}
        </div>
        <div className="ed-track">
          {tl.placed.map((p, i) => {
            const a = p.scene.asset_id ? media.find((m) => m.id === p.scene.asset_id) : undefined;
            const th = thumbOf(a);
            return (
              <button
                key={p.scene.id}
                type="button"
                draggable
                className={`ed-clip k-${p.scene.kind}${i === sel ? " sel" : ""}${dropAt === i ? " drop" : ""}`}
                style={{ flexGrow: p.scene.duration, minWidth: `${Math.max(70, p.scene.duration * 34)}px` }}
                onClick={() => setSel(i)}
                onDoubleClick={() => (setSel(i), setTool("text"))}
                onDragStart={() => (drag.current = i)}
                onDragOver={(e) => (e.preventDefault(), setDropAt(i))}
                onDragLeave={() => setDropAt(null)}
                onDrop={() => {
                  setDropAt(null);
                  if (drag.current !== null) move(drag.current, i);
                }}
                aria-label={`סצנה ${i + 1}: ${KIND[p.scene.kind]}`}
              >
                {th && <span className="th">{Array.from({ length: Math.max(1, Math.round(p.scene.duration / 1.5)) }, (_, k) => <img key={k} src={`/api/files/${th}`} alt="" loading="lazy" />)}</span>}
                <span className="num">{i + 1}</span>
                <span className="dur">{p.scene.duration.toFixed(1)}״</span>
                <span className="lbl">{p.scene.kind === "end" ? p.scene.cta || "סיום" : p.scene.text || KIND[p.scene.kind]}</span>
              </button>
            );
          })}
          <button type="button" className="ed-add" onClick={() => addSceneWith()}>＋ סצנה</button>
        </div>
      </section>

      <nav className="ed-tabbar" aria-label="כלים">
        {TOOLS.map((t) => (
          <button key={t.id} type="button" className={tool === t.id ? "on" : ""} onClick={() => setTool(t.id)}>
            <span aria-hidden><Icon name={t.icon} size={20} /></span>
            {t.label}
          </button>
        ))}
      </nav>
    </main>
  );
}
