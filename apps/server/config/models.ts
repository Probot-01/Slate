export const MODEL_CONFIG = {
  // Migrated from "gemini-2.5-flash-lite" (restricted to existing API keys only as of Aug 2026).
  // See Decision Log entry 1 and README Known Limitations.
  default: process.env.SLATE_MODEL ?? "gemini-3.5-flash-lite",
  experimentArms: {
    "cfg_A_512":  { model: "gemini-3.5-flash-lite", resolution: 512 },
    "cfg_B_1024": { model: "gemini-3.5-flash-lite", resolution: 1024 },
    "cfg_C_1536": { model: "gemini-3.5-flash-lite", resolution: 1536 },
  }
} as const;
