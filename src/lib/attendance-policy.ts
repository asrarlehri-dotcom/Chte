export type AttendanceStatus = "PRESENT" | "ABSENT" | "LEAVE";

export type VerificationMethod = "MANUAL" | "FINGERPRINT" | "FACE";

export type PolicyPreset =
  | "ANY_ALL"
  | "MANUAL_ONLY"
  | "FINGERPRINT_ONLY"
  | "FACE_ONLY"
  | "BIOMETRIC_ONLY"
  | "CUSTOM";

export interface AttendanceMethodConfig {
  manual: boolean;
  fingerprint: boolean;
  face: boolean;
}

export interface AttendancePolicyConfig {
  preset: PolicyPreset;
  studentMethods: AttendanceMethodConfig;
  staffMethods: AttendanceMethodConfig;
  allowAdminLeaveOverride: boolean;
  requireConcernedFacultyAuth: boolean;
  allowAdminClassOverride: boolean;
  faceMatchThreshold: number;
  scannerBridgeUrl: string;
  autoSyncOnLoad: boolean;
}

export const PRESET_DEFINITIONS: Record<
  PolicyPreset,
  {
    label: string;
    shortLabel: string;
    description: string;
    methods: AttendanceMethodConfig | null;
  }
> = {
  ANY_ALL: {
    label: "Any of 3 Options (Manual A/P/L, Fingerprint, or Face)",
    shortLabel: "Flexible (All 3)",
    description:
      "Accept attendance via any option: Manual A/P/L, Fingerprint Scanner, or Face Recognition.",
    methods: { manual: true, fingerprint: true, face: true },
  },
  MANUAL_ONLY: {
    label: "Manual A / P / L Only",
    shortLabel: "Manual Only",
    description: "Restrict marking strictly to teacher/admin Manual P, A, or L selection.",
    methods: { manual: true, fingerprint: false, face: false },
  },
  FINGERPRINT_ONLY: {
    label: "Fingerprint Biometric Only",
    shortLabel: "Fingerprint Only",
    description: "Require verified Fingerprint Biometric scan to mark Present.",
    methods: { manual: false, fingerprint: true, face: false },
  },
  FACE_ONLY: {
    label: "Face Recognition Only",
    shortLabel: "Face Only",
    description: "Require live Camera Face Recognition verification to mark Present.",
    methods: { manual: false, fingerprint: false, face: true },
  },
  BIOMETRIC_ONLY: {
    label: "Biometric Only (Fingerprint or Face)",
    shortLabel: "Biometric Only",
    description: "Accept either Fingerprint or Face Recognition; block manual Present.",
    methods: { manual: false, fingerprint: true, face: true },
  },
  CUSTOM: {
    label: "Custom Method Combination",
    shortLabel: "Custom Policy",
    description: "Customize enabled verification modes independently for Students and Staff.",
    methods: null,
  },
};

export const DEFAULT_ATTENDANCE_POLICY: AttendancePolicyConfig = {
  preset: "ANY_ALL",
  studentMethods: { manual: true, fingerprint: true, face: true },
  staffMethods: { manual: true, fingerprint: true, face: true },
  allowAdminLeaveOverride: true,
  requireConcernedFacultyAuth: true,
  allowAdminClassOverride: false,
  faceMatchThreshold: 0.84,
  scannerBridgeUrl: "http://localhost:8989",
  autoSyncOnLoad: true,
};

export function resolveMethodsForPreset(
  preset: PolicyPreset,
  fallback?: AttendanceMethodConfig
): AttendanceMethodConfig {
  const mapped = PRESET_DEFINITIONS[preset]?.methods;
  if (mapped) return { ...mapped };
  return fallback
    ? {
        manual: Boolean(fallback.manual),
        fingerprint: Boolean(fallback.fingerprint),
        face: Boolean(fallback.face),
      }
    : { manual: true, fingerprint: true, face: true };
}

export function normalizeAttendancePolicy(raw: unknown): AttendancePolicyConfig {
  if (!raw) return { ...DEFAULT_ATTENDANCE_POLICY };
  let obj: Record<string, unknown> = {};
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return { ...DEFAULT_ATTENDANCE_POLICY };
    }
  } else if (typeof raw === "object") {
    obj = raw as Record<string, unknown>;
  }

  const presetCandidate = String(obj.preset || "ANY_ALL") as PolicyPreset;
  const preset: PolicyPreset = presetCandidate in PRESET_DEFINITIONS ? presetCandidate : "ANY_ALL";

  const parseMethods = (val: unknown, fallback: AttendanceMethodConfig): AttendanceMethodConfig => {
    if (!val || typeof val !== "object") return { ...fallback };
    const m = val as Record<string, unknown>;
    const manual = typeof m.manual === "boolean" ? m.manual : fallback.manual;
    const fingerprint = typeof m.fingerprint === "boolean" ? m.fingerprint : fallback.fingerprint;
    const face = typeof m.face === "boolean" ? m.face : fallback.face;
    if (!manual && !fingerprint && !face) {
      return { manual: true, fingerprint: false, face: false };
    }
    return { manual, fingerprint, face };
  };

  const studentMethods =
    preset === "CUSTOM"
      ? parseMethods(obj.studentMethods, DEFAULT_ATTENDANCE_POLICY.studentMethods)
      : resolveMethodsForPreset(preset, parseMethods(obj.studentMethods, DEFAULT_ATTENDANCE_POLICY.studentMethods));

  const staffMethods =
    preset === "CUSTOM"
      ? parseMethods(obj.staffMethods, DEFAULT_ATTENDANCE_POLICY.staffMethods)
      : resolveMethodsForPreset(preset, parseMethods(obj.staffMethods, DEFAULT_ATTENDANCE_POLICY.staffMethods));

  const rawThresh = Number(obj.faceMatchThreshold);
  const faceMatchThreshold =
    !Number.isNaN(rawThresh) && rawThresh >= 0.7 && rawThresh <= 0.98
      ? Number(rawThresh.toFixed(2))
      : DEFAULT_ATTENDANCE_POLICY.faceMatchThreshold;

  return {
    preset,
    studentMethods,
    staffMethods,
    allowAdminLeaveOverride:
      typeof obj.allowAdminLeaveOverride === "boolean" ? obj.allowAdminLeaveOverride : true,
    requireConcernedFacultyAuth:
      typeof obj.requireConcernedFacultyAuth === "boolean"
        ? obj.requireConcernedFacultyAuth
        : true,
    allowAdminClassOverride:
      typeof obj.allowAdminClassOverride === "boolean" ? obj.allowAdminClassOverride : false,
    faceMatchThreshold,
    scannerBridgeUrl:
      typeof obj.scannerBridgeUrl === "string" && obj.scannerBridgeUrl.trim()
        ? obj.scannerBridgeUrl.trim()
        : DEFAULT_ATTENDANCE_POLICY.scannerBridgeUrl,
    autoSyncOnLoad: typeof obj.autoSyncOnLoad === "boolean" ? obj.autoSyncOnLoad : true,
  };
}

export function getAllowedMethodsForScope(
  policy: AttendancePolicyConfig,
  scope: "STUDENT" | "STAFF"
): AttendanceMethodConfig {
  return scope === "STAFF" ? policy.staffMethods : policy.studentMethods;
}

export function canAcceptAttendanceMethod(
  policy: AttendancePolicyConfig,
  scope: "STUDENT" | "STAFF",
  method: VerificationMethod,
  targetStatus: AttendanceStatus = "PRESENT"
): { allowed: boolean; reason?: string } {
  const methods = getAllowedMethodsForScope(policy, scope);

  if (method === "FINGERPRINT") {
    if (!methods.fingerprint) {
      return {
        allowed: false,
        reason: `Fingerprint verification is disabled under the active Attendance Policy (${PRESET_DEFINITIONS[policy.preset].shortLabel}).`,
      };
    }
    return { allowed: true };
  }

  if (method === "FACE") {
    if (!methods.face) {
      return {
        allowed: false,
        reason: `Face Recognition is disabled under the active Attendance Policy (${PRESET_DEFINITIONS[policy.preset].shortLabel}).`,
      };
    }
    return { allowed: true };
  }

  // MANUAL
  if (methods.manual) {
    return { allowed: true };
  }

  if (policy.allowAdminLeaveOverride && (targetStatus === "ABSENT" || targetStatus === "LEAVE")) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: `Manual PRESENT marking is disabled by active policy (${PRESET_DEFINITIONS[policy.preset].shortLabel}). Please scan via Fingerprint or Face Recognition.`,
  };
}
