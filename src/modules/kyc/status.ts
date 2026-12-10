export const KYC_TONE = {
  not_started: "muted",
  pending: "warning",
  in_review: "warning",
  approved: "success",
  rejected: "destructive",
  expired: "destructive",
} as const;
export type KycStatus = keyof typeof KYC_TONE;
