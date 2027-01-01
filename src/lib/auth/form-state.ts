export type FormState = {
  status: "idle" | "error" | "success" | "confirmation_required";
  message?: string;
  email?: string;
};

export const INITIAL_FORM_STATE: FormState = { status: "idle" };

export type OtpVerifyState = {
  status: "idle" | "verified" | "error";
  message?: string;
  nextPath?: string;
};

export const INITIAL_OTP_VERIFY_STATE: OtpVerifyState = { status: "idle" };
