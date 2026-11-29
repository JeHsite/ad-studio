import { graph, metaLive, pageToken } from "./client";

export interface LeadEvent {
  leadgen_id: string;
  page_id: string;
  form_id?: string;
  ad_id?: string;
}

/** מפרק webhook של leadgen מדף פייסבוק */
export function parseLeadWebhook(body: unknown): LeadEvent[] {
  const out: LeadEvent[] = [];
  const entries = (body as { object?: string; entry?: { changes?: { field: string; value: LeadEvent }[] }[] })?.entry ?? [];
  for (const e of entries) for (const c of e.changes ?? []) if (c.field === "leadgen" && c.value?.leadgen_id) out.push(c.value);
  return out;
}

/** מושך את פרטי הליד (שם, טלפון...) לפי המזהה */
export async function fetchLead(ev: LeadEvent): Promise<Record<string, string>> {
  if (!metaLive()) return { full_name: "ליד לדוגמה", phone_number: "050-0000000" };
  const r = await graph<{ field_data: { name: string; values: string[] }[]; created_time: string }>(`/${ev.leadgen_id}`, {
    token: await pageToken(ev.page_id),
  });
  const data: Record<string, string> = { created_time: r.created_time };
  for (const f of r.field_data) data[f.name] = f.values.join(", ");
  return data;
}

export function formatLead(data: Record<string, unknown>): string {
  const name = data.full_name ?? data.name ?? "";
  const phone = data.phone_number ?? data.phone ?? "";
  const rest = Object.entries(data)
    .filter(([k]) => !["full_name", "name", "phone_number", "phone", "created_time"].includes(k))
    .map(([k, v]) => `${k}: ${v}`);
  return [`👤 ${name}`, phone ? `📞 ${phone}` : "", ...rest].filter(Boolean).join("\n");
}
