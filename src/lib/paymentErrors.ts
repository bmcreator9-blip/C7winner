import { supabase } from "@/integrations/supabase/client";

export type PaymentChannel = "hosted_fields" | "apple_pay" | "google_pay" | "paypal";
export type PaymentStage =
  | "init" | "eligibility" | "render" | "create_order"
  | "validate_merchant" | "confirm" | "capture" | "submit" | "user_cancel";

interface LogArgs {
  channel: PaymentChannel;
  stage: PaymentStage;
  error?: any;
  amount?: number;
  currency?: string;
  orderId?: string;
}

/** Send a structured payment error to the backend audit log (fire-and-forget). */
export function logPaymentError({ channel, stage, error, amount, currency, orderId }: LogArgs) {
  const payload = {
    channel, stage, amount, currency, orderId,
    code: error?.code ?? error?.name ?? error?.errorName ?? error?.statusCode ?? null,
    message: error?.details?.[0]?.description ?? error?.message ?? (typeof error === "string" ? error : null),
    debugId: error?.paypalDebugId ?? error?.debug_id ?? null,
  };
  // Don't block the UI on logging
  try {
    supabase.functions.invoke("log-payment-error", { body: payload }).catch(() => {});
  } catch { /* noop */ }
  // Keep a structured client trace too
  // eslint-disable-next-line no-console
  console.error(`[payment:${channel}:${stage}]`, payload, error);
}

/** Map a raw PayPal/wallet error to a clear, user-facing message. */
export function friendlyPaymentMessage(channel: PaymentChannel, error: any): string {
  const issue = error?.details?.[0]?.issue ?? error?.errorName ?? error?.code ?? "";
  const raw = String(issue).toUpperCase();

  const map: Record<string, string> = {
    INSTRUMENT_DECLINED: "Your card was declined. Please try a different card.",
    CARD_BRAND_NOT_SUPPORTED: "This card brand isn't supported. Try Visa, Mastercard, Amex, or Discover.",
    CARD_NUMBER_INVALID: "Card number is invalid. Please check and try again.",
    INVALID_EXPIRY: "Card expiry is invalid.",
    INVALID_SECURITY_CODE: "CVV is invalid. Please re-enter the security code.",
    PAYER_ACTION_REQUIRED: "Additional verification required by your bank. Please retry.",
    INSUFFICIENT_FUNDS: "Insufficient funds. Please try a different card or amount.",
    CURRENCY_NOT_SUPPORTED: "This currency isn't supported for this payment method.",
    GOOGLEPAY_CONFIG_ERROR: "Google Pay isn't available on this device or account.",
    APPLEPAY_CONFIG_ERROR: "Apple Pay isn't available on this device or browser.",
    CANCELED: "Payment was cancelled.",
  };
  if (map[raw]) return map[raw];

  // Fallbacks per channel
  if (channel === "apple_pay") return error?.message || "Apple Pay payment failed. Please try another method.";
  if (channel === "google_pay") return error?.message || "Google Pay payment failed. Please try another method.";
  return error?.details?.[0]?.description || error?.message || "Card was declined. Please try another card.";
}
