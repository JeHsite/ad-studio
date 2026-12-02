"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AssetInfo } from "@/lib/db/repo";
import type { VideoProject } from "@/lib/db/video-repo";
import type { QaReport } from "@/lib/video/qa";
import { timeline, type Scene, type SceneKind, type VideoSpec } from "@/lib/video/spec";
import { MediaThumb, uploadFile } from "../../VideoTab";

const KIND: Record<SceneKind, string> = { clip: "סרטון", image: "תמונה", ai: "קטע AI", title: "כותרת", end: "סיום" };
const MOODS: Record<string, string> = { energetic: "אנרגטית", calm: "רגועה", luxury: "יוקרתית", happy: "שמחה", emotional: "מרגשת", none: "בלי מוזיקה" };
const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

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
  const drag = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clipRef = useRef<HTMLVideoElement | null>(null);

  const load = useCallback(async () => {
    const [p, v] = await Promise.all([
      fetch(`/api/admin/videos/${projectId}`).then((r) => r.json()),
      fetch(`/api/admin/videos?business_id=${businessId}`).then((r) => r.json()),
    ]);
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
  if (!spec || !project || !tl) return <main className="wrap"><p className="muted">טוען…</p></main>;
  const scene = spec.scenes[Math.min(sel, spec.scenes.length - 1)];
  const asset = scene?.asset_id ? media.find((m) => m.id === scene.asset_id) : undefined;
  const setScene = (patch: Partial<Scene>) => update((s) => Object.assign(s.scenes[sel], patch));
  const qa = project.qa as QaReport | null;
  const outdated = project.status === "draft" && !!project.output_asset_id;

  async function action(a: "render" | "undo" | "approve" | "send") {
    await flush();
    setMsg(null);
    setBusy(a === "render" ? "מרנדר… (חצי דקה עד 3 דקות עם קטעי AI)" : "רגע…");
    const r = await fetch(`/api/admin/videos/${projectId}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: a, critic }) }).then((x) => x.json());
    setBusy(null);
    if (r.error) return setMsg({ text: r.error, bad: true });
    if (r.project) {
      setProject(r.project);
      setSpec(r.project.spec);
      setFrameV((v) => v + 1);
    }
    if (a === "render") setMsg({ text: r.status === "ready" ? `✓ ${r.message}${r.warnings?.length ? ` · ${r.warnings[0]}` : ""}` : r.message, bad: r.status === "failed" });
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

  return (
    <main className="wrap veditor">
      <header className="top">
        <input
          className="vtitle"
          aria-label="שם הסרטון"
          defaultValue={project.title}
          onBlur={(e) => e.target.value !== project.title && fetch(`/api/admin/videos/${projectId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: e.target.value }) })}
        />
        <span className="small muted">
          {tl.total.toFixed(1)} שניות · {spec.scenes.length} סצנות ·{" "}
          {saving === "saving" ? "שומר…" : saving === "dirty" ? "לא נשמר" : saving === "saved" ? "נשמר ✓" : ""}
        </span>
        <nav style={{ marginInlineStart: "auto" }} className="small">
          <Link href={`/dashboard/${businessId}#video`}>← כל הסרטונים</Link>
        </nav>
      </header>

      <div className="row vbar">
        <button disabled={!!busy} onClick={() => action("render")}>🎬 {project.output_asset_id ? "רינדור מחדש" : "רינדור"}</button>
        <label className="tog small"><input type="checkbox" checked={critic} onChange={(e) => setCritic(e.target.checked)} /> בדיקת איכות ותיקון אוטומטי</label>
        <button className="ghost sm" disabled={!!busy || !project.history?.length} onClick={() => action("undo")}>↶ ביטול</button>
        <button className="ghost sm" disabled={!!busy || !project.output_asset_id || outdated} onClick={() => action("send")}>שליחה לבעל העסק</button>
        <button className="ghost sm" disabled={!!busy || !project.output_asset_id || outdated} onClick={() => action("approve")}>אישור</button>
        <button
          className="ghost sm"
          disabled={!!busy || !project.output_asset_id || outdated}
          onClick={() => dispatchEvent(new CustomEvent("saar:open", { detail: { text: `תפרסם את הסרטון "${project.title}" (video_asset_id: ${project.output_asset_id}) ב` } }))}
          title="סער מכין פוסט עם הסרטון ושולח לאישור"
        >
          📣 פרסום לרשתות
        </button>
        {busy && <span className="small muted"><span className="spinner" /> {busy}</span>}
      </div>
      {msg && <div className={msg.bad ? "err" : "why small"}>{msg.text}</div>}

      <div className="vgrid">
        {/* תצוגה */}
        <section className="vpreview">
          <div className={`frame a${spec.aspect.replace(":", "x")}`}>
            {project.output_asset_id && !outdated && project.status !== "rendering" ? (
              <video key={project.output_asset_id} src={`/api/files/${project.output_asset_id}`} controls playsInline poster={project.poster_asset_id ? `/api/files/${project.poster_asset_id}` : undefined} />
            ) : (
              <img src={`/api/admin/videos/${projectId}/frame?scene=${sel}&v=${frameV}`} alt={`תצוגה של סצנה ${sel + 1}`} />
            )}
          </div>
          <p className="small muted" style={{ textAlign: "center" }}>
            {project.output_asset_id && !outdated ? "הסרטון המרונדר" : `תצוגה מקדימה של סצנה ${sel + 1}${outdated ? " · יש שינויים: צריך רינדור מחדש" : ""}`}
          </p>
          {qa && (
            <div className="qa small">
              <b>בדיקת איכות: {qa.critic?.score ?? qa.score}/100</b>
              {qa.fixed?.map((f) => <div key={f}>🔧 {f}</div>)}
              {qa.critic?.applied?.map((f) => <div key={f}>✨ {f}</div>)}
              {qa.critic?.notes?.map((f) => <div key={f}>👁️ {f}</div>)}
              {qa.advice?.map((f) => <div key={f}>💡 {f}</div>)}
            </div>
          )}
        </section>

        {/* עריכת סצנה */}
        <section className="card vinspect">
          {scene && (
            <>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <h2 style={{ margin: 0 }}>סצנה {sel + 1}</h2>
                <div className="row" style={{ gap: 4 }}>
                  <button className="ghost sm" title="הזזה אחורה" onClick={() => move(sel, sel - 1)} disabled={sel === 0}>→</button>
                  <button className="ghost sm" title="הזזה קדימה" onClick={() => move(sel, sel + 1)} disabled={sel === spec.scenes.length - 1}>←</button>
                  <button className="ghost sm" onClick={() => update((s) => s.scenes.splice(sel + 1, 0, { ...structuredClone(scene), id: newId() }))}>שכפול</button>
                  <button className="ghost sm" disabled={spec.scenes.length < 2} onClick={() => { update((s) => s.scenes.splice(sel, 1)); setSel(Math.max(0, sel - 1)); }}>מחיקה</button>
                </div>
              </div>
              <div className="fields">
                <label className="f">סוג
                  <select value={scene.kind} onChange={(e) => setScene({ kind: e.target.value as SceneKind })}>
                    {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label className="f">משך (שנ׳)
                  <input type="number" step="0.1" min="0.8" max="15" value={scene.duration} disabled={scene.kind === "clip" && !!clipLen}
                    onChange={(e) => setScene({ duration: Number(e.target.value) })} />
                </label>
              </div>

              {(scene.kind === "clip" || scene.kind === "image" || scene.kind === "ai") && (
                <div className="mediapick">
                  {asset ? <MediaThumb a={asset} /> : <span className="muted small">{scene.kind === "ai" ? "קטע AI מתוך תיאור בלבד (או בחרו תמונת מוצר)" : "לא נבחר חומר"}</span>}
                  <button className="ghost sm" onClick={() => setPicker(!picker)}>{picker ? "סגירה" : "החלפת חומר"}</button>
                </div>
              )}
              {picker && (
                <div className="mediagrid sm">
                  {media.filter((m) => scene.kind !== "image" || m.mime.startsWith("image/")).map((m) => (
                    <MediaThumb key={m.id} a={m} selected={m.id === scene.asset_id} onClick={() => { setScene({ asset_id: m.id, kind: scene.kind === "ai" ? "ai" : m.mime.startsWith("video/") ? "clip" : "image", trim_start: undefined, trim_end: undefined, captions: undefined, ai_status: undefined, ai_request: undefined }); setPicker(false); }} />
                  ))}
                  <label className="media add">
                    <input type="file" accept="video/*,image/*" hidden onChange={(e) => uploadAndUse(e.target.files)} />
                    <span>＋ העלאה</span>
                  </label>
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

              {scene.kind === "ai" && (
                <label className="f">תיאור התנועה (באנגלית עדיף)
                  <input type="text" dir="ltr" value={scene.ai_prompt ?? ""} placeholder="slow cinematic push-in, soft morning light" onChange={(e) => setScene({ ai_prompt: e.target.value, ai_status: undefined, ai_request: undefined })} />
                  {scene.ai_status && <span className="small muted">מצב: {scene.ai_status === "ready" ? "מוכן ✓" : scene.ai_status === "pending" ? "בהכנה…" : `נכשל: ${scene.ai_error ?? ""}`}</span>}
                </label>
              )}

              <label className="f">{scene.kind === "end" ? "משפט סיום" : "טקסט על המסך"}
                <textarea value={scene.text ?? ""} maxLength={140} onChange={(e) => setScene({ text: e.target.value })} />
              </label>
              {scene.kind === "end" ? (
                <label className="f">כפתור
                  <input type="text" value={scene.cta ?? ""} placeholder="כתבו לנו בוואטסאפ" onChange={(e) => setScene({ cta: e.target.value })} />
                </label>
              ) : (
                <div className="fields">
                  <label className="f">מיקום
                    <select value={scene.text_pos ?? "bottom"} onChange={(e) => setScene({ text_pos: e.target.value as Scene["text_pos"] })}>
                      <option value="top">למעלה</option><option value="center">באמצע</option><option value="bottom">למטה</option>
                    </select>
                  </label>
                  <label className="f">סגנון
                    <select value={scene.text_style ?? "label"} onChange={(e) => setScene({ text_style: e.target.value as Scene["text_style"] })}>
                      <option value="bold">גדול עם רקע</option><option value="label">תווית</option><option value="subtle">עדין</option>
                    </select>
                  </label>
                  {scene.kind === "image" && (
                    <label className="f">תנועה
                      <select value={scene.motion ?? "zoom_in"} onChange={(e) => setScene({ motion: e.target.value as Scene["motion"] })}>
                        <option value="zoom_in">זום פנימה</option><option value="zoom_out">זום החוצה</option><option value="pan">תנועה לצד</option><option value="none">בלי</option>
                      </select>
                    </label>
                  )}
                  <label className="f">מעבר לבאה
                    <select value={scene.transition ?? "cut"} onChange={(e) => setScene({ transition: e.target.value as Scene["transition"] })}>
                      <option value="cut">חיתוך</option><option value="fade">דהייה</option><option value="slide">החלקה</option>
                    </select>
                  </label>
                </div>
              )}
              {spec.voiceover.enabled && (
                <label className="f">קריינות לסצנה
                  <input type="text" value={scene.voice ?? ""} placeholder="משפט אחד שהקריינית אומרת" onChange={(e) => setScene({ voice: e.target.value })} />
                </label>
              )}
            </>
          )}

          <h3>כל הסרטון</h3>
          <div className="fields">
            <label className="f">גודל
              <select value={spec.aspect} onChange={(e) => update((s) => (s.aspect = e.target.value as VideoSpec["aspect"]))}>
                <option value="9:16">9:16 רילס</option><option value="4:5">4:5 פיד</option><option value="1:1">1:1</option>
              </select>
            </label>
            <label className="f">מוזיקה
              <select value={spec.music.mood} onChange={(e) => update((s) => { s.music.mood = e.target.value as VideoSpec["music"]["mood"]; s.music.asset_id = undefined; })}>
                {Object.entries(MOODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="f">עוצמה
              <input type="range" min={0} max={1} step={0.05} value={spec.music.volume} onChange={(e) => update((s) => (s.music.volume = Number(e.target.value)))} />
            </label>
            <label className="f">גופן
              <select value={spec.font} onChange={(e) => update((s) => (s.font = e.target.value as VideoSpec["font"]))}>
                <option value="Heebo">Heebo (מודרני)</option><option value="Frank Ruhl Libre">פרנק רוהל (קלאסי)</option>
              </select>
            </label>
          </div>
          <div className="row" style={{ gap: 14 }}>
            <label className="tog small"><input type="checkbox" checked={spec.voiceover.enabled} onChange={(e) => update((s) => (s.voiceover.enabled = e.target.checked))} /> קריינות</label>
            {spec.voiceover.enabled && (
              <select value={spec.voiceover.voice} style={{ width: "auto" }} onChange={(e) => update((s) => { s.voiceover.voice = e.target.value as "female" | "male"; s.scenes.forEach((x) => (x.voice_asset_id = undefined)); })}>
                <option value="female">קול נשי</option><option value="male">קול גברי</option>
              </select>
            )}
            <label className="tog small"><input type="checkbox" checked={spec.captions} onChange={(e) => update((s) => (s.captions = e.target.checked))} /> כתוביות</label>
            <label className="tog small"><input type="checkbox" checked={spec.logo} onChange={(e) => update((s) => (s.logo = e.target.checked))} /> לוגו</label>
          </div>
        </section>
      </div>

      {/* ציר זמן: גוררים לשינוי סדר */}
      <section className="timeline" aria-label="ציר זמן">
        {tl.placed.map((p, i) => (
          <button
            key={p.scene.id}
            type="button"
            draggable
            className={`tl ${i === sel ? "sel" : ""} k-${p.scene.kind}`}
            style={{ flexGrow: p.scene.duration }}
            onClick={() => setSel(i)}
            onDragStart={() => (drag.current = i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => drag.current !== null && move(drag.current, i)}
          >
            <span className="n">{i + 1}</span>
            <span className="k">{KIND[p.scene.kind]} · {p.scene.duration.toFixed(1)}״</span>
            <span className="tx">{p.scene.kind === "end" ? p.scene.cta : p.scene.text || "—"}</span>
          </button>
        ))}
        <button type="button" className="tl add" onClick={() => { update((s) => s.scenes.splice(Math.max(0, s.scenes.length - 1), 0, { id: newId(), kind: "title", duration: 2.2, text: "", text_style: "bold", text_pos: "center", transition: "fade" })); setSel(Math.max(0, spec.scenes.length - 1)); }}>＋ סצנה</button>
      </section>
    </main>
  );
}
