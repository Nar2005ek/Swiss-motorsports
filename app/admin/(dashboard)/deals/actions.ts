"use server"

import { revalidatePath } from "next/cache"
import { createClient } from "@/lib/supabase/server"

function num(value: FormDataEntryValue | null): number | null {
  if (value === null || value === "") return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function str(value: FormDataEntryValue | null): string | null {
  if (value === null) return null
  const s = String(value).trim()
  return s === "" ? null : s
}

async function requireAuth() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")
  return supabase
}

function revalidateDeals(id?: string | null) {
  revalidatePath("/admin/deals")
  revalidatePath("/specials")
  revalidatePath("/")
  if (id) revalidatePath(`/specials/${id}`)
}

export async function saveDeal(formData: FormData) {
  const supabase = await requireAuth()

  const id = str(formData.get("id"))
  const images = (formData.getAll("images") as string[]).map((s) => s.trim()).filter(Boolean)

  const payload = {
    year: num(formData.get("year")),
    make: str(formData.get("make")) ?? "",
    model: str(formData.get("model")) ?? "",
    trim: str(formData.get("trim")),
    monthly_payment: num(formData.get("monthly_payment")),
    due_at_signing: num(formData.get("due_at_signing")),
    down_payment: num(formData.get("down_payment")),
    lease_term: num(formData.get("lease_term")),
    miles_per_year: num(formData.get("miles_per_year")),
    msrp: num(formData.get("msrp")),
    exterior_color: str(formData.get("exterior_color")),
    interior_color: str(formData.get("interior_color")),
    stock_number: str(formData.get("stock_number")),
    vin: str(formData.get("vin")),
    description: str(formData.get("description")),
    image_url: images[0] ?? null,
    images,
    status: str(formData.get("status")) ?? "active",
  }

  if (id) {
    const { error } = await supabase.from("deals").update(payload).eq("id", id)
    if (error) return { error: error.message }
  } else {
    const { data: maxRow } = await supabase
      .from("deals")
      .select("sort_order")
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle()
    const nextOrder = typeof maxRow?.sort_order === "number" ? maxRow.sort_order + 1 : 0
    const { error } = await supabase.from("deals").insert({ ...payload, sort_order: nextOrder })
    if (error) return { error: error.message }
  }

  revalidateDeals(id)
  return { success: true }
}

export async function setDealStatus(id: string, status: "active" | "hidden") {
  const supabase = await requireAuth()
  if (status !== "active" && status !== "hidden") return { error: "Invalid special status" }

  const previousStatus = status === "active" ? "hidden" : "active"
  const { data, error } = await supabase
    .from("deals")
    .update({ status })
    .eq("id", id)
    .eq("status", previousStatus)
    .select("id")
    .maybeSingle()

  if (error) return { error: error.message }
  revalidateDeals(id)
  if (!data) return { error: "This special changed or is no longer available." }
  return { success: true }
}

export async function deleteDeal(id: string) {
  const supabase = await requireAuth()
  const { error } = await supabase.from("deals").delete().eq("id", id)
  if (error) return { error: error.message }
  revalidateDeals(id)
  return { success: true }
}

export async function reorderDeals(orderedIds: string[]) {
  const supabase = await requireAuth()

  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    return { error: "No deals to reorder." }
  }

  const unique = new Set(orderedIds)
  if (unique.size !== orderedIds.length) {
    return { error: "Invalid deal order." }
  }

  const updates = orderedIds.map((dealId, index) =>
    supabase.from("deals").update({ sort_order: index }).eq("id", dealId),
  )

  const results = await Promise.all(updates)
  const failed = results.find((r) => r.error)
  if (failed?.error) {
    return { error: failed.error.message }
  }

  revalidatePath("/admin/deals")
  revalidatePath("/specials")
  revalidatePath("/")
  return { success: true }
}
