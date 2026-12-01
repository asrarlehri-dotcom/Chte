"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  ClipboardCheck,
  Fingerprint,
  ScanFace,
  Sliders,
  RefreshCw,
  Printer,
  Download,
  UserCheck,
  Search,
  AlertTriangle,
  BarChart3,
  FileText,
  CheckCircle2,
  ShieldAlert,
} from "lucide-react";
import { PortalPageHeader } from "@/components/common/PortalPageHeader";
import { useSettings } from "@/lib/useSettings";
import AttendancePolicyModal from "@/components/attendance/AttendancePolicyModal";
import BiometricKioskModal, { BiometricRosterSubject } from "@/components/attendance/BiometricKioskModal";
import OfficialAttendancePrintSheet from "@/components/attendance/OfficialAttendancePrintSheet";
import {
  AttendancePolicyConfig,
  AttendanceStatus,
  DEFAULT_ATTENDANCE_POLICY,
  PRESET_DEFINITIONS,
  VerificationMethod,
  canAcceptAttendanceMethod,
  getAllowedMethodsForScope,
} from "@/lib/attendance-policy";

type ProgramOption = { id: string; name: string; educationLevel: string };
type GroupOption = { id: string; name: string; programId: string };
type CourseOption = {
  id: string;
  title: string;
  code: string;
  semester: number;
  programId: string;
  session: string;
};

interface StudentAttendanceRow {
  studentId: string;
  rollNumber: string;
  name: string;
  fatherName: string | null;
  session: string | null;
  semester: number | null;
  programId: string | null;
  programName: string | null;
  groupName: string | null;
  photoUrl: string | null;
  status: AttendanceStatus;
  isMarked: boolean;
  verificationMethod: VerificationMethod;
  remarks: string;
  checkInTime: string | null;
  confidenceScore: number | null;
  hasFace: boolean;
  faceDescriptor: number[] | null;
  hasFingerprint: boolean;
  webauthnCredentialId: string | null;
  fingerprintTemplateId: string | null;
}

interface StudentAnalyticsRow {
  studentId: string;
  rollNumber: string;
  name: string;
  programName: string | null;
  semester: number | null;
  session: string | null;
  totalDays: number;
  presentCount: number;
  absentCount: number;
  leaveCount: number;
  percentage: number;
  manualCount: number;
  fingerprintCount: number;
  faceCount: number;
  shortAttendance: boolean;
}

interface StudentAttendancePortalProps {
  defaultEducationLevel?: "BS" | "INTERMEDIATE";
  lockEducationLevel?: boolean;
  title?: string;
  subtitle?: string;
}

export default function StudentAttendancePortal({
  defaultEducationLevel = "BS",
  lockEducationLevel = false,
  title = "Student Attendance System",
  subtitle = "Auto-synced with Admissions — Manual (A / P / L), Fingerprint Biometric & Live Face Recognition.",
}: StudentAttendancePortalProps) {
  const { collegeName, collegeLogo, collegeTagline } = useSettings();
  const [educationLevel, setEducationLevel] = useState<"BS" | "INTERMEDIATE">(defaultEducationLevel);

  // Catalog Filters
  const [allPrograms, setAllPrograms] = useState<ProgramOption[]>([]);
  const [groups, setGroups] = useState<GroupOption[]>([]);
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [sessions, setSessions] = useState<string[]>([]);

  // Active Filter Values
  const [selectedProgram, setSelectedProgram] = useState("ALL");
  const [selectedSession, setSelectedSession] = useState("ALL");
  const [selectedSemester, setSelectedSemester] = useState("0");
  const [selectedCourse, setSelectedCourse] = useState("DAILY_CLASS");
  const [selectedGroup, setSelectedGroup] = useState("ALL");
  const [date, setDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [searchQuery, setSearchQuery] = useState("");

  // Range Analytics
  const [viewTab, setViewTab] = useState<"DAILY" | "ANALYTICS" | "PRINT">("DAILY");
  const [analyticsFrom, setAnalyticsFrom] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  });
  const [analyticsTo, setAnalyticsTo] = useState(() => new Date().toISOString().split("T")[0]);
  const [analyticsRows, setAnalyticsRows] = useState<StudentAnalyticsRow[]>([]);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);

  // Roster & Statuses
  const [rows, setRows] = useState<StudentAttendanceRow[]>([]);
  const [policy, setPolicy] = useState<AttendancePolicyConfig>(DEFAULT_ATTENDANCE_POLICY);
  const autoSyncRef = useRef(policy.autoSyncOnLoad);
  useEffect(() => {
    autoSyncRef.current = policy.autoSyncOnLoad;
  }, [policy.autoSyncOnLoad]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncNotice, setSyncNotice] = useState("");
  const [feedback, setFeedback] = useState<{ type: "success" | "error" | ""; text: string }>({
    type: "",
    text: "",
  });

  // Modals
  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [kioskOpen, setKioskOpen] = useState(false);
  const [kioskTab, setKioskTab] = useState<"FACE" | "FINGERPRINT" | "ENROLL">("FACE");
  const [kioskTargetId, setKioskTargetId] = useState<string>("");

  useEffect(() => {
    const loadCatalogs = async () => {
      try {
        const [pRes, gRes, cRes, sRes] = await Promise.all([
          fetch("/api/programs"),
          fetch("/api/groups"),
          fetch("/api/courses"),
          fetch("/api/settings"),
        ]);
        if (pRes.ok) {
          const data = (await pRes.json()) as ProgramOption[];
          setAllPrograms(data);
        }
        if (gRes.ok) {
          setGroups((await gRes.json()) as GroupOption[]);
        }
        if (cRes.ok) {
          setCourses((await cRes.json()) as CourseOption[]);
        }
        const { filterValidSessions, DEFAULT_ALL_SESSIONS } = await import("@/lib/sessionHelper");
        if (sRes.ok) {
          const sData = (await sRes.json()) as { ACADEMIC_SESSIONS?: string };
          setSessions(
            sData.ACADEMIC_SESSIONS
              ? filterValidSessions(sData.ACADEMIC_SESSIONS)
              : DEFAULT_ALL_SESSIONS
          );
        } else {
          setSessions(DEFAULT_ALL_SESSIONS);
        }
      } catch (err) {
        console.error("Failed to initialize attendance catalogs:", err);
      }
    };
    loadCatalogs();
  }, []);

  const buildQueryParams = useCallback(
    (extra: Record<string, string> = {}) => {
      const params = new URLSearchParams({
        educationLevel,
        date,
        programId: selectedProgram,
        session: selectedSession,
        semester: selectedSemester,
        courseId: selectedCourse,
        groupId: selectedGroup,
        meta: "1",
        ...extra,
      });
      return params.toString();
    },
    [
      educationLevel,
      date,
      selectedProgram,
      selectedSession,
      selectedSemester,
      selectedCourse,
      selectedGroup,
    ]
  );

  const loadRoster = useCallback(
    async (forceSync = false) => {
      setLoading(true);
      if (forceSync) setFeedback({ type: "", text: "" });
      try {
        const qs = buildQueryParams({
          sync: forceSync || autoSyncRef.current ? "true" : "false",
        });
        const res = await fetch(`/api/attendance?${qs}`);
        const json = (await res.json()) as {
          records?: StudentAttendanceRow[];
          policy?: AttendancePolicyConfig;
          syncSummary?: { syncedStudentsCount: number; syncedEnrollmentsCount: number };
          error?: string;
        };
        if (!res.ok) {
          setFeedback({ type: "error", text: json.error || "Failed to load students." });
          return;
        }
        if (Array.isArray(json.records)) {
          setRows(json.records);
        }
        if (json.policy) {
          setPolicy(json.policy);
        }
        if (json.syncSummary && json.syncSummary.syncedStudentsCount > 0) {
          setSyncNotice(
            `Auto-Synced ${json.syncSummary.syncedStudentsCount} newly approved admission(s) & ${json.syncSummary.syncedEnrollmentsCount} course enrollment(s).`
          );
        } else if (forceSync) {
          setSyncNotice("Admissions & Student Enrollment synced — roster is up to date.");
        }
      } catch {
        setFeedback({ type: "error", text: "Network error while loading attendance roster." });
      } finally {
        setLoading(false);
      }
    },
    [buildQueryParams]
  );

  const loadAnalytics = useCallback(async () => {
    setLoadingAnalytics(true);
    try {
      const qs = buildQueryParams({
        mode: "analytics",
        from: analyticsFrom,
        to: analyticsTo,
        sync: "false",
      });
      const res = await fetch(`/api/attendance?${qs}`);
      const json = (await res.json()) as { analytics?: StudentAnalyticsRow[]; error?: string };
      if (res.ok && Array.isArray(json.analytics)) {
        setAnalyticsRows(json.analytics);
      }
    } finally {
      setLoadingAnalytics(false);
    }
  }, [buildQueryParams, analyticsFrom, analyticsTo]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadRoster(false);
    });
    return () => {
      active = false;
    };
  }, [loadRoster]);

  useEffect(() => {
    if (viewTab !== "ANALYTICS") return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAnalytics();
    });
    return () => {
      active = false;
    };
  }, [viewTab, loadAnalytics]);

  const allowedMethods = useMemo(() => getAllowedMethodsForScope(policy, "STUDENT"), [policy]);

  const filteredPrograms = useMemo(
    () => allPrograms.filter((p) => p.educationLevel === educationLevel),
    [allPrograms, educationLevel]
  );

  const filteredGroups = useMemo(
    () =>
      selectedProgram !== "ALL"
        ? groups.filter((g) => g.programId === selectedProgram)
        : groups,
    [groups, selectedProgram]
  );

  const filteredCourses = useMemo(
    () =>
      courses.filter((c) => {
        if (selectedProgram !== "ALL" && c.programId !== selectedProgram) return false;
        if (selectedSemester !== "0" && String(c.semester) !== selectedSemester) return false;
        if (selectedSession !== "ALL" && c.session !== selectedSession) return false;
        return true;
      }),
    [courses, selectedProgram, selectedSemester, selectedSession]
  );

  const visibleRows = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.rollNumber.toLowerCase().includes(q) ||
        (r.programName || "").toLowerCase().includes(q)
    );
  }, [rows, searchQuery]);

  const visibleAnalytics = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return analyticsRows;
    return analyticsRows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.rollNumber.toLowerCase().includes(q) ||
        (r.programName || "").toLowerCase().includes(q)
    );
  }, [analyticsRows, searchQuery]);

  const handleStatusChange = (studentId: string, status: AttendanceStatus) => {
    const check = canAcceptAttendanceMethod(policy, "STUDENT", "MANUAL", status);
    if (!check.allowed) {
      setFeedback({ type: "error", text: check.reason || "Action blocked by policy." });
      return;
    }
    setFeedback({ type: "", text: "" });
    setRows((prev) =>
      prev.map((r) =>
        r.studentId === studentId
          ? {
              ...r,
              status,
              verificationMethod: "MANUAL",
              checkInTime:
                status === "PRESENT"
                  ? r.checkInTime ||
                    new Date().toLocaleTimeString("en-US", {
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: true,
                    })
                  : null,
              confidenceScore: null,
            }
          : r
      )
    );
  };

  const handleRemarksChange = (studentId: string, remarks: string) => {
    setRows((prev) =>
      prev.map((r) => (r.studentId === studentId ? { ...r, remarks } : r))
    );
  };

  const handleMarkAll = (status: AttendanceStatus) => {
    const check = canAcceptAttendanceMethod(policy, "STUDENT", "MANUAL", status);
    if (!check.allowed) {
      setFeedback({ type: "error", text: check.reason || "Bulk manual marking is blocked by policy." });
      return;
    }
    setFeedback({ type: "", text: "" });
    const nowTime = new Date().toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        status,
        verificationMethod: "MANUAL",
        checkInTime: status === "PRESENT" ? r.checkInTime || nowTime : null,
        confidenceScore: null,
      }))
    );
  };

  const handleSaveSheet = async () => {
    if (rows.length === 0) return;
    setSaving(true);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch("/api/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          educationLevel,
          date,
          courseId: selectedCourse,
          programId: selectedProgram,
          session: selectedSession,
          semester: selectedSemester !== "0" ? selectedSemester : null,
          groupId: selectedGroup,
          records: rows.map((r) => ({
            studentId: r.studentId,
            status: r.status,
            verificationMethod: r.verificationMethod,
            remarks: r.remarks,
            checkInTime: r.checkInTime,
            confidenceScore: r.confidenceScore,
          })),
        }),
      });
      const json = (await res.json()) as { success?: boolean; count?: number; error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: json.error || "Failed to save student attendance." });
      } else {
        setFeedback({
          type: "success",
          text: `Saved attendance sheet successfully for ${json.count || rows.length} student(s).`,
        });
        await loadRoster(false);
      }
    } catch {
      setFeedback({ type: "error", text: "Network error while saving attendance." });
    } finally {
      setSaving(false);
    }
  };

  const handleVerifiedBiometricCheckIn = async (params: {
    subjectId: string;
    method: "FACE" | "FINGERPRINT";
    confidenceScore?: number;
  }) => {
    try {
      const res = await fetch("/api/attendance", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: params.subjectId,
          educationLevel,
          date,
          courseId: selectedCourse,
          programId: selectedProgram,
          session: selectedSession,
          semester: selectedSemester !== "0" ? selectedSemester : null,
          method: params.method,
          status: "PRESENT",
          confidenceScore: params.confidenceScore,
        }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        checkInTime?: string;
        error?: string;
      };
      if (!res.ok) {
        return { ok: false, error: json.error || "Verification rejected by policy." };
      }

      setRows((prev) =>
        prev.map((r) =>
          r.studentId === params.subjectId
            ? {
                ...r,
                status: "PRESENT",
                isMarked: true,
                verificationMethod: params.method,
                checkInTime: json.checkInTime || r.checkInTime,
                confidenceScore: params.confidenceScore ?? null,
              }
            : r
        )
      );
      return { ok: true, time: json.checkInTime };
    } catch {
      return { ok: false, error: "Network error during biometric check-in." };
    }
  };

  const exportCSV = () => {
    const headers =
      viewTab === "ANALYTICS"
        ? ["Roll No", "Student Name", "Program", "Sem", "Session", "Total Days", "Present", "Absent", "Leave", "Percentage", "Manual", "Fingerprint", "Face"]
        : ["Roll No", "Student Name", "Program", "Sem", "Session", "Status (P/A/L)", "Verification Mode", "Time", "Remarks"];

    const csvRows =
      viewTab === "ANALYTICS"
        ? visibleAnalytics.map((a) => [
            a.rollNumber,
            a.name,
            a.programName || "",
            a.semester ?? "",
            a.session || "",
            a.totalDays,
            a.presentCount,
            a.absentCount,
            a.leaveCount,
            `${a.percentage}%`,
            a.manualCount,
            a.fingerprintCount,
            a.faceCount,
          ])
        : visibleRows.map((r) => [
            r.rollNumber,
            r.name,
            r.programName || "",
            r.semester ?? "",
            r.session || "",
            r.status,
            r.verificationMethod,
            r.checkInTime || "",
            r.remarks || "",
          ]);

    const csv = [
      headers.join(","),
      ...csvRows.map((row) =>
        row.map((val) => `"${String(val ?? "").replace(/"/g, '""')}"`).join(",")
      ),
    ].join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Student_Attendance_${date}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const stats = useMemo(() => {
    const present = rows.filter((r) => r.status === "PRESENT").length;
    const absent = rows.filter((r) => r.status === "ABSENT").length;
    const leave = rows.filter((r) => r.status === "LEAVE").length;
    const bioVerified = rows.filter(
      (r) => r.verificationMethod === "FACE" || r.verificationMethod === "FINGERPRINT"
    ).length;
    const rate = rows.length > 0 ? Math.round((present / rows.length) * 100) : 0;
    return { total: rows.length, present, absent, leave, bioVerified, rate };
  }, [rows]);

  const kioskRoster: BiometricRosterSubject[] = useMemo(
    () =>
      rows.map((r) => ({
        id: r.studentId,
        name: r.name,
        code: r.rollNumber,
        subtitle: `${r.programName || educationLevel}${r.semester ? ` • Sem ${r.semester}` : ""}`,
        profilePhoto: r.photoUrl,
        hasFace: r.hasFace,
        faceDescriptor: r.faceDescriptor,
        hasFingerprint: r.hasFingerprint,
        webauthnCredentialId: r.webauthnCredentialId,
        fingerprintTemplateId: r.fingerprintTemplateId,
        status: r.status,
        isMarked: r.isMarked,
      })),
    [rows, educationLevel]
  );

  const selectedCourseObj = courses.find((c) => c.id === selectedCourse);
  const selectedProgramObj = allPrograms.find((p) => p.id === selectedProgram);
  const scopeLabel = [
    educationLevel,
    selectedProgramObj?.name || "All Programs",
    selectedSession !== "ALL" ? `Session ${selectedSession}` : "All Sessions",
    selectedSemester !== "0" ? `Sem ${selectedSemester}` : null,
    selectedCourseObj ? `${selectedCourseObj.title} (${selectedCourseObj.code})` : "Daily Class Register",
  ]
    .filter(Boolean)
    .join(" • ");

  return (
    <div className="space-y-5 print:space-y-0">
      <style jsx global>{`
        @media print {
          @page {
            size: letter portrait;
            margin: 8mm 9mm;
          }
          html,
          body {
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>

      {/* Top Page Header */}
      <PortalPageHeader
        title={title}
        subtitle={subtitle}
        icon={<ClipboardCheck className="w-6 h-6" />}
        badge={
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200">
            Policy: {PRESET_DEFINITIONS[policy.preset].shortLabel}
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPolicyModalOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5 text-emerald-400" />
            <span>Verification Mode</span>
          </button>
          <button
            type="button"
            onClick={() => loadRoster(true)}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Sync Admissions</span>
          </button>
        </div>
      </PortalPageHeader>

      {syncNotice && (
        <div className="p-3 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs font-bold flex items-center justify-between gap-2 print:hidden">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
            <span>{syncNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setSyncNotice("")}
            className="text-[11px] underline font-bold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {feedback.text && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between print:hidden ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback({ type: "", text: "" })}
            className="underline text-[11px] cursor-pointer"
          >
            Close
          </button>
        </div>
      )}

      {/* Policy & Verification Controls Card */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4 print:hidden">
        {/* Level Switcher + Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          {!lockEducationLevel ? (
            <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
              {(["BS", "INTERMEDIATE"] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => {
                    setEducationLevel(lvl);
                    setSelectedProgram("ALL");
                    setSelectedCourse("DAILY_CLASS");
                    setSelectedGroup("ALL");
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                    educationLevel === lvl
                      ? "bg-slate-900 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {lvl === "BS" ? "BS Degree Programs" : "Intermediate Classes"}
                </button>
              ))}
            </div>
          ) : (
            <div className="text-xs font-black text-slate-700 uppercase tracking-wider">
              {educationLevel} Student Cohort Filters
            </div>
          )}

          {/* Accepted Verification Mode Pills */}
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
            <span className="text-slate-400 uppercase tracking-wider text-[10px]">
              Active Options:
            </span>
            <span
              className={`px-2.5 py-1 rounded-full border ${
                allowedMethods.manual
                  ? "bg-blue-50 text-blue-800 border-blue-200"
                  : "bg-slate-100 text-slate-400 border-slate-200 line-through"
              }`}
            >
              A / P / L Manual
            </span>
            <span
              className={`px-2.5 py-1 rounded-full border ${
                allowedMethods.fingerprint
                  ? "bg-amber-50 text-amber-800 border-amber-200"
                  : "bg-slate-100 text-slate-400 border-slate-200 line-through"
              }`}
            >
              Fingerprint
            </span>
            <span
              className={`px-2.5 py-1 rounded-full border ${
                allowedMethods.face
                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                  : "bg-slate-100 text-slate-400 border-slate-200 line-through"
              }`}
            >
              Face Recognition
            </span>
          </div>
        </div>

        {/* Cohort Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">
              Program
            </label>
            <select
              value={selectedProgram}
              onChange={(e) => {
                setSelectedProgram(e.target.value);
                setSelectedCourse("DAILY_CLASS");
                setSelectedGroup("ALL");
              }}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white"
            >
              <option value="ALL">-- All Programs --</option>
              {filteredPrograms.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {educationLevel === "BS" ? (
            <>
              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">
                  Session
                </label>
                <select
                  value={selectedSession}
                  onChange={(e) => {
                    setSelectedSession(e.target.value);
                    setSelectedCourse("DAILY_CLASS");
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white"
                >
                  <option value="ALL">-- All Sessions --</option>
                  {sessions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">
                  Semester
                </label>
                <select
                  value={selectedSemester}
                  onChange={(e) => {
                    setSelectedSemester(e.target.value);
                    setSelectedCourse("DAILY_CLASS");
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white"
                >
                  <option value="0">-- All Semesters --</option>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
                    <option key={sem} value={String(sem)}>
                      Semester {sem}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">
                  Course / Daily Register
                </label>
                <select
                  value={selectedCourse}
                  onChange={(e) => setSelectedCourse(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white"
                >
                  <option value="DAILY_CLASS">Daily Class Register (All Courses)</option>
                  {filteredCourses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : (
            <div className="sm:col-span-3">
              <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">
                Group / Section
              </label>
              <select
                value={selectedGroup}
                onChange={(e) => setSelectedGroup(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white"
              >
                <option value="ALL">-- All Groups --</option>
                {filteredGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">
              Date
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono font-bold bg-white"
            />
          </div>

          <div>
            <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">
              Search Student
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Roll No / Name"
                className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold bg-white"
              />
            </div>
          </div>
        </div>

        {/* Biometric Kiosk & View Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!allowedMethods.face || rows.length === 0}
              onClick={() => {
                setKioskTab("FACE");
                setKioskTargetId("");
                setKioskOpen(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 shadow-xs disabled:opacity-40 cursor-pointer"
            >
              <ScanFace className="w-4 h-4" />
              <span>Face Recognition Scan</span>
            </button>

            <button
              type="button"
              disabled={!allowedMethods.fingerprint || rows.length === 0}
              onClick={() => {
                setKioskTab("FINGERPRINT");
                setKioskTargetId("");
                setKioskOpen(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black flex items-center gap-1.5 shadow-xs disabled:opacity-40 cursor-pointer"
            >
              <Fingerprint className="w-4 h-4" />
              <span>Fingerprint Scan</span>
            </button>

            <button
              type="button"
              disabled={rows.length === 0}
              onClick={() => {
                setKioskTab("ENROLL");
                setKioskTargetId(rows[0]?.studentId || "");
                setKioskOpen(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 shadow-xs disabled:opacity-40 cursor-pointer"
            >
              <UserCheck className="w-4 h-4" />
              <span>Enroll Biometrics</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
              {[
                { id: "DAILY" as const, label: "Register (A/P/L)", icon: ClipboardCheck },
                { id: "ANALYTICS" as const, label: "Range Analytics", icon: BarChart3 },
                { id: "PRINT" as const, label: "Official Sheet", icon: FileText },
              ].map((v) => {
                const Icon = v.icon;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setViewTab(v.id)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                      viewTab === v.id ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-white"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{v.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={exportCSV}
              className="px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (viewTab === "DAILY") setViewTab("PRINT");
                setTimeout(() => window.print(), 120);
              }}
              className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Report</span>
            </button>
          </div>
        </div>
      </div>

      {/* KPI Metrics Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 print:hidden">
        {[
          { label: "Total Students", val: stats.total, cls: "bg-white border-slate-200 text-slate-900" },
          { label: "Present (P)", val: stats.present, cls: "bg-emerald-50 border-emerald-200 text-emerald-900" },
          { label: "Absent (A)", val: stats.absent, cls: "bg-rose-50 border-rose-200 text-rose-900" },
          { label: "Leave (L)", val: stats.leave, cls: "bg-amber-50 border-amber-200 text-amber-900" },
          { label: "Bio Verified", val: stats.bioVerified, cls: "bg-indigo-50 border-indigo-200 text-indigo-900" },
          { label: "Attendance Rate", val: `${stats.rate}%`, cls: "bg-slate-900 border-slate-900 text-white" },
        ].map((kpi) => (
          <div key={kpi.label} className={`p-3.5 rounded-2xl border shadow-2xs ${kpi.cls}`}>
            <div className="text-[10px] font-black uppercase tracking-wider opacity-75">
              {kpi.label}
            </div>
            <div className="text-xl font-black mt-0.5">{kpi.val}</div>
          </div>
        ))}
      </div>

      {/* VIEW 1: DAILY A / P / L REGISTER */}
      {viewTab === "DAILY" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden print:hidden">
          {!allowedMethods.manual && (
            <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Strict Policy Active ({PRESET_DEFINITIONS[policy.preset].shortLabel}): Use Fingerprint or Face Recognition above to verify Present (P).
                {policy.allowAdminLeaveOverride
                  ? " Admin Leave (L) / Absent (A) marking remains enabled."
                  : ""}
              </span>
            </div>
          )}

          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-black text-slate-700 uppercase tracking-wider">
              Daily Student Register ({visibleRows.length} Students)
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleMarkAll("PRESENT")}
                className="px-3 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-xs font-black border border-emerald-300 cursor-pointer"
              >
                All P (Present)
              </button>
              <button
                type="button"
                onClick={() => handleMarkAll("ABSENT")}
                className="px-3 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-900 text-xs font-black border border-rose-300 cursor-pointer"
              >
                All A (Absent)
              </button>
              <button
                type="button"
                onClick={() => handleMarkAll("LEAVE")}
                className="px-3 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-black border border-amber-300 cursor-pointer"
              >
                All L (Leave)
              </button>
            </div>
          </div>

          {loading ? (
            <div className="py-16 text-center text-sm font-bold text-slate-400">
              Syncing admissions &amp; loading students...
            </div>
          ) : visibleRows.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <p className="text-sm font-bold text-slate-500">
                No active students found matching selected Program / Session / Semester filters.
              </p>
              <p className="text-xs text-slate-400">
                Click &ldquo;Sync Admissions&rdquo; above if new admissions were just approved.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase text-slate-500">
                    <th className="p-3 w-10 text-center">#</th>
                    <th className="p-3">Student &amp; Biometrics</th>
                    <th className="p-3">Roll No &amp; Cohort</th>
                    <th className="p-3 text-center w-48">Status (A / P / L)</th>
                    <th className="p-3 text-center">Verification Mode</th>
                    <th className="p-3 w-52">Remarks / Leave Note</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row, idx) => (
                    <tr key={row.studentId} className="border-b border-slate-100 hover:bg-slate-50/70">
                      <td className="p-3 text-center font-bold text-slate-400">{idx + 1}</td>
                      <td className="p-3">
                        <div className="flex items-center gap-2.5">
                          {row.photoUrl ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={row.photoUrl}
                              alt={row.name}
                              className="w-9 h-9 rounded-xl object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-xl bg-slate-800 text-white font-black text-xs flex items-center justify-center shrink-0">
                              {row.name.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <div className="font-bold text-slate-900 text-sm leading-tight">
                              {row.name}
                            </div>
                            <div className="flex items-center gap-1.5 mt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setKioskTab("ENROLL");
                                  setKioskTargetId(row.studentId);
                                  setKioskOpen(true);
                                }}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                                  row.hasFace
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    : "bg-slate-50 text-slate-400 border-slate-200 hover:text-slate-700"
                                }`}
                              >
                                {row.hasFace ? "Face ✓" : "+ Face"}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setKioskTab("ENROLL");
                                  setKioskTargetId(row.studentId);
                                  setKioskOpen(true);
                                }}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                                  row.hasFingerprint
                                    ? "bg-amber-50 text-amber-700 border-amber-200"
                                    : "bg-slate-50 text-slate-400 border-slate-200 hover:text-slate-700"
                                }`}
                              >
                                {row.hasFingerprint ? "FP ✓" : "+ FP"}
                              </button>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-mono font-bold text-slate-800">{row.rollNumber}</div>
                        <div className="text-[11px] text-slate-500">
                          {row.programName || educationLevel}
                          {row.semester ? ` • Sem ${row.semester}` : ""}
                          {row.session ? ` (${row.session})` : ""}
                        </div>
                      </td>
                      <td className="p-3 text-center">
                        <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 gap-1">
                          {(
                            [
                              { val: "PRESENT" as const, short: "P", activeCls: "bg-emerald-600 text-white shadow-xs" },
                              { val: "ABSENT" as const, short: "A", activeCls: "bg-rose-600 text-white shadow-xs" },
                              { val: "LEAVE" as const, short: "L", activeCls: "bg-amber-500 text-white shadow-xs" },
                            ] as const
                          ).map((btn) => {
                            const active = row.status === btn.val;
                            return (
                              <button
                                key={btn.val}
                                type="button"
                                onClick={() => handleStatusChange(row.studentId, btn.val)}
                                title={`Mark ${btn.val}`}
                                className={`w-9 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                                  active
                                    ? btn.activeCls
                                    : "bg-white text-slate-600 hover:bg-slate-200/70"
                                }`}
                              >
                                {btn.short}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="p-3 text-center">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                            row.verificationMethod === "FACE"
                              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                              : row.verificationMethod === "FINGERPRINT"
                                ? "bg-amber-50 text-amber-800 border-amber-200"
                                : "bg-slate-100 text-slate-700 border-slate-200"
                          }`}
                        >
                          {row.verificationMethod === "FACE"
                            ? `Face${row.confidenceScore ? ` (${row.confidenceScore}%)` : ""}`
                            : row.verificationMethod === "FINGERPRINT"
                              ? "Fingerprint"
                              : "Manual"}
                        </span>
                        {row.checkInTime && (
                          <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                            {row.checkInTime}
                          </div>
                        )}
                      </td>
                      <td className="p-3">
                        <input
                          type="text"
                          value={row.remarks}
                          onChange={(e) => handleRemarksChange(row.studentId, e.target.value)}
                          placeholder={row.status === "LEAVE" ? "Leave reason..." : "Optional remark"}
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs bg-slate-50/70 focus:bg-white"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {visibleRows.length > 0 && (
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between flex-wrap gap-3">
              <div className="text-xs text-slate-500 font-semibold">
                P = Present ({stats.present}) • A = Absent ({stats.absent}) • L = Leave ({stats.leave})
              </div>
              <button
                type="button"
                onClick={handleSaveSheet}
                disabled={saving}
                className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-md disabled:opacity-50 cursor-pointer"
              >
                {saving ? "Saving Register..." : "💾 Save Attendance Sheet"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: RANGE ANALYTICS & SHORT ATTENDANCE ALERTS */}
      {viewTab === "ANALYTICS" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden print:hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-black text-slate-800 uppercase tracking-wider">
              Attendance Analytics &amp; Defaulter Tracker (&lt; 75%)
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="font-bold text-slate-600">From:</label>
              <input
                type="date"
                value={analyticsFrom}
                onChange={(e) => setAnalyticsFrom(e.target.value)}
                className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono text-xs"
              />
              <label className="font-bold text-slate-600">To:</label>
              <input
                type="date"
                value={analyticsTo}
                onChange={(e) => setAnalyticsTo(e.target.value)}
                className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono text-xs"
              />
              <button
                type="button"
                onClick={loadAnalytics}
                className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer"
              >
                Refresh Report
              </button>
            </div>
          </div>

          {loadingAnalytics ? (
            <div className="py-12 text-center text-xs font-bold text-slate-400">
              Computing student attendance metrics...
            </div>
          ) : visibleAnalytics.length === 0 ? (
            <div className="py-12 text-center text-xs font-semibold text-slate-400">
              No student records in selected range.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase text-slate-500">
                    <th className="p-3">#</th>
                    <th className="p-3">Roll No</th>
                    <th className="p-3">Student Name</th>
                    <th className="p-3 text-center">Total Classes</th>
                    <th className="p-3 text-center">Present (P)</th>
                    <th className="p-3 text-center">Absent (A)</th>
                    <th className="p-3 text-center">Leave (L)</th>
                    <th className="p-3 text-center">Manual / FP / Face</th>
                    <th className="p-3 text-center">Attendance %</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleAnalytics.map((a, idx) => (
                    <tr
                      key={a.studentId}
                      className={`border-b border-slate-100 ${a.shortAttendance ? "bg-rose-50/40" : ""}`}
                    >
                      <td className="p-3 text-slate-400 font-bold">{idx + 1}</td>
                      <td className="p-3 font-mono font-bold text-slate-800">{a.rollNumber}</td>
                      <td className="p-3">
                        <div className="font-bold text-slate-900">{a.name}</div>
                        <div className="text-[10px] text-slate-500">
                          {a.programName || educationLevel} {a.semester ? `• Sem ${a.semester}` : ""}
                        </div>
                      </td>
                      <td className="p-3 text-center font-bold">{a.totalDays}</td>
                      <td className="p-3 text-center font-black text-emerald-700">{a.presentCount}</td>
                      <td className="p-3 text-center font-black text-rose-700">{a.absentCount}</td>
                      <td className="p-3 text-center font-black text-amber-700">{a.leaveCount}</td>
                      <td className="p-3 text-center font-mono text-[11px] text-slate-600">
                        {a.manualCount} / {a.fingerprintCount} / {a.faceCount}
                      </td>
                      <td className="p-3 text-center">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-black text-xs ${
                            a.shortAttendance
                              ? "bg-rose-100 text-rose-800 border border-rose-300"
                              : "bg-emerald-100 text-emerald-800 border border-emerald-200"
                          }`}
                        >
                          {a.shortAttendance && <AlertTriangle className="w-3 h-3" />}
                          {a.percentage}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* VIEW 3: OFFICIAL PRINTABLE SHEET (Always shown during print) */}
      <div className={viewTab === "PRINT" ? "block" : "hidden print:block"}>
        <OfficialAttendancePrintSheet
          subjectType="STUDENT"
          reportMode={viewTab === "ANALYTICS" ? "ANALYTICS" : "DAILY"}
          collegeName={collegeName}
          collegeLogo={collegeLogo}
          collegeTagline={collegeTagline}
          reportTitle="OFFICIAL STUDENT ATTENDANCE REGISTER"
          scopeSubtitle={scopeLabel}
          dateLabel={
            viewTab === "ANALYTICS" ? `Period: ${analyticsFrom} to ${analyticsTo}` : `Date: ${date}`
          }
          dailyRows={visibleRows.map((r) => ({
            id: r.studentId,
            code: r.rollNumber,
            name: r.name,
            secondary: `${r.programName || ""}${r.semester ? ` • Sem ${r.semester}` : ""}`,
            status: r.status,
            verificationMethod: r.verificationMethod,
            checkInTime: r.checkInTime,
            remarks: r.remarks,
          }))}
          analyticsRows={visibleAnalytics.map((a) => ({
            id: a.studentId,
            code: a.rollNumber,
            name: a.name,
            secondary: `${a.programName || ""}${a.semester ? ` • Sem ${a.semester}` : ""}`,
            totalDays: a.totalDays,
            presentCount: a.presentCount,
            absentCount: a.absentCount,
            leaveCount: a.leaveCount,
            percentage: a.percentage,
            manualCount: a.manualCount,
            fingerprintCount: a.fingerprintCount,
            faceCount: a.faceCount,
          }))}
        />
      </div>

      {/* Modals */}
      {policyModalOpen && (
        <AttendancePolicyModal
          isOpen={policyModalOpen}
          onClose={() => setPolicyModalOpen(false)}
          initialPolicy={policy}
          scopeLabel="Student & Staff Attendance"
          onSaved={(updated) => {
            setPolicy(updated);
            setFeedback({
              type: "success",
              text: `Verification Policy updated: ${PRESET_DEFINITIONS[updated.preset].shortLabel}`,
            });
          }}
        />
      )}

      {kioskOpen && (
        <BiometricKioskModal
          isOpen={kioskOpen}
          onClose={() => setKioskOpen(false)}
          subjectType="STUDENT"
          initialTab={kioskTab}
          initialSubjectId={kioskTargetId}
          roster={kioskRoster}
          policy={policy}
          onVerifiedCheckIn={handleVerifiedBiometricCheckIn}
          onBiometricsUpdated={() => loadRoster(false)}
        />
      )}
    </div>
  );
}
