import { signAsset } from "../files";
import { demoId, graph, metaLive, pageToken } from "./client";

export interface PostDraft {
  text: string;
  image_asset_id?: string;
  platforms: ("facebook" | "instagram")[];
}

/** מפרסם פוסט לדף הפייסבוק ו/או לאינסטגרם. נקרא רק אחרי אישור */
export async function publishPost(ids: { page_id?: string; ig_user_id?: string }, draft: PostDraft, image?: Uint8Array) {
  const result: Record<string, string> = {};
  if (!metaLive()) {
    for (const p of draft.platforms) result[p] = demoId("post");
    return { demo: true, ...result };
  }
  if (draft.platforms.includes("facebook")) {
    if (!ids.page_id) throw new Error("לא מחובר דף פייסבוק לעסק");
    const token = await pageToken(ids.page_id);
    if (image) {
      const form = new FormData();
      form.append("caption", draft.text);
      form.append("source", new Blob([Buffer.from(image)], { type: "image/png" }), "post.png");
      result.facebook = (await graph<{ post_id?: string; id: string }>(`/${ids.page_id}/photos`, { method: "POST", form, token })).id;
    } else {
      result.facebook = (await graph<{ id: string }>(`/${ids.page_id}/feed`, { method: "POST", params: { message: draft.text }, token })).id;
    }
  }
  if (draft.platforms.includes("instagram")) {
    if (!ids.ig_user_id) throw new Error("לא מחובר חשבון אינסטגרם עסקי");
    if (!draft.image_asset_id) throw new Error("פוסט באינסטגרם חייב תמונה");
    // אינסטגרם מושך את התמונה מכתובת ציבורית: קישור חתום לשעה
    const container = await graph<{ id: string }>(`/${ids.ig_user_id}/media`, {
      method: "POST",
      params: { image_url: signAsset(draft.image_asset_id), caption: draft.text },
    });
    result.instagram = (await graph<{ id: string }>(`/${ids.ig_user_id}/media_publish`, { method: "POST", params: { creation_id: container.id } })).id;
  }
  return { demo: false, ...result };
}
