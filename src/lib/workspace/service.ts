import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../supabase/database.types";
import type { VerifiedIdentity } from "../auth/flows";
import { firstIssueMessage, merchantInputSchema, profileInputSchema } from "../auth/validation";

export type WorkspaceClient = Pick<SupabaseClient<Database>, "from">;

export type ProfileRecord = Database["public"]["Tables"]["profiles"]["Row"];
export type MerchantRecord = Database["public"]["Tables"]["merchants"]["Row"];

export type ServiceResult<T> =
  | { ok: true; data: T; idempotent?: boolean }
  | { ok: false; message: string };

const PROFILE_COLUMNS = "id, display_name, role, created_at, updated_at";
const MERCHANT_COLUMNS = "id, owner_user_id, display_name, business_type, created_at, updated_at";

export function isUniqueViolation(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === "23505";
}

export function isForeignKeyViolation(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === "23503";
}

export function buildProfileInsertPayload(
  identity: Pick<VerifiedIdentity, "userId">,
  displayName: string,
  now: string = new Date().toISOString(),
) {
  // The row id always comes from the server-verified identity. Role is never
  // part of the payload and remains a database-defaulted 'customer'.
  return {
    id: identity.userId,
    display_name: displayName,
    updated_at: now,
  };
}

export function buildMerchantInsertPayload(
  identity: Pick<VerifiedIdentity, "userId">,
  displayName: string,
  businessType: string | null,
) {
  // owner_user_id is derived from the verified identity, never form input.
  return {
    owner_user_id: identity.userId,
    display_name: displayName,
    business_type: businessType,
  };
}

export async function saveProfile(
  client: WorkspaceClient,
  identity: Pick<VerifiedIdentity, "userId">,
  input: { displayName: unknown },
  now: string = new Date().toISOString(),
): Promise<ServiceResult<ProfileRecord>> {
  const parsed = profileInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: firstIssueMessage(parsed.error) };
  }

  const payload = buildProfileInsertPayload(identity, parsed.data.displayName, now);
  const inserted = await client
    .from("profiles")
    .insert(payload)
    .select(PROFILE_COLUMNS)
    .single();

  if (!inserted.error && inserted.data) {
    return { ok: true, data: inserted.data };
  }

  if (!isUniqueViolation(inserted.error)) {
    return { ok: false, message: "We couldn't save your profile. Please try again." };
  }

  // The profile already exists. Update only mutable columns: migration 0002
  // deliberately does not grant UPDATE on id or role.
  const updated = await client
    .from("profiles")
    .update({
      display_name: parsed.data.displayName,
      updated_at: now,
    })
    .eq("id", identity.userId)
    .select(PROFILE_COLUMNS)
    .maybeSingle();

  if (updated.error || !updated.data) {
    return { ok: false, message: "We couldn't save your profile. Please try again." };
  }

  return { ok: true, data: updated.data };
}

export async function onboardMerchant(
  client: WorkspaceClient,
  identity: Pick<VerifiedIdentity, "userId">,
  input: { displayName: unknown; businessType?: unknown },
): Promise<ServiceResult<MerchantRecord>> {
  const parsed = merchantInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: firstIssueMessage(parsed.error) };
  }

  // Idempotency check: return the existing workspace owned by this identity.
  const existing = await client
    .from("merchants")
    .select(MERCHANT_COLUMNS)
    .eq("owner_user_id", identity.userId)
    .maybeSingle();

  if (existing.error) {
    return { ok: false, message: "We couldn't load your merchant workspace. Please try again." };
  }
  if (existing.data) {
    return { ok: true, data: existing.data, idempotent: true };
  }

  const payload = buildMerchantInsertPayload(identity, parsed.data.displayName, parsed.data.businessType);
  const { data, error } = await client
    .from("merchants")
    .insert(payload)
    .select(MERCHANT_COLUMNS)
    .single();

  if (!error && data) {
    return { ok: true, data, idempotent: false };
  }

  // A concurrent duplicate submission hits the unique owner index. Treat it
  // as an idempotent success if the owner's workspace now exists.
  if (isUniqueViolation(error)) {
    const retry = await client
      .from("merchants")
      .select(MERCHANT_COLUMNS)
      .eq("owner_user_id", identity.userId)
      .maybeSingle();
    if (!retry.error && retry.data) {
      return { ok: true, data: retry.data, idempotent: true };
    }
  }

  if (isForeignKeyViolation(error)) {
    return { ok: false, message: "Create your profile before onboarding a merchant workspace." };
  }

  return { ok: false, message: "We couldn't create your merchant workspace. Please try again." };
}

export async function updateMerchant(
  client: WorkspaceClient,
  identity: Pick<VerifiedIdentity, "userId">,
  input: { displayName: unknown; businessType?: unknown },
  now: string = new Date().toISOString(),
): Promise<ServiceResult<MerchantRecord>> {
  const parsed = merchantInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: firstIssueMessage(parsed.error) };
  }

  // Scope by the verified owner identity; the browser never supplies a merchant id.
  const { data, error } = await client
    .from("merchants")
    .update({
      display_name: parsed.data.displayName,
      business_type: parsed.data.businessType,
      updated_at: now,
    })
    .eq("owner_user_id", identity.userId)
    .select(MERCHANT_COLUMNS)
    .maybeSingle();

  if (error) {
    return { ok: false, message: "We couldn't update your merchant workspace. Please try again." };
  }
  if (!data) {
    return { ok: false, message: "We couldn't find a merchant workspace owned by your account." };
  }
  return { ok: true, data };
}

export async function loadWorkspace(
  client: WorkspaceClient,
  identity: Pick<VerifiedIdentity, "userId">,
): Promise<
  | { ok: true; profile: ProfileRecord | null; merchant: MerchantRecord | null }
  | { ok: false; message: string }
> {
  const [profileResult, merchantResult] = await Promise.all([
    client
      .from("profiles")
      .select(PROFILE_COLUMNS)
      .eq("id", identity.userId)
      .maybeSingle(),
    client
      .from("merchants")
      .select(MERCHANT_COLUMNS)
      .eq("owner_user_id", identity.userId)
      .maybeSingle(),
  ]);

  if (profileResult.error || merchantResult.error) {
    return { ok: false, message: "We couldn't load your workspace right now. Please try again." };
  }

  return {
    ok: true,
    profile: profileResult.data,
    merchant: merchantResult.data,
  };
}
