export type FormState = {
  status: "idle" | "error" | "success" | "confirmation_required";
  message?: string;
  email?: string;
};

export const INITIAL_FORM_STATE: FormState = { status: "idle" };
