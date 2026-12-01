"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  UserCheck,
  Fingerprint,
  ScanFace,
  Sliders,
  RefreshCw,
  Printer,
  Download,
  Search,
  BarChart3,
  FileText,
  ClipboardCheck,
  Clock,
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

interface DepartmentOption {
  id: string;
  name: string;
}

interface StaffAttendanceRow {
  facultyId: string;
  name: string;
  email: string;
  fatherName: string | null;
  designation: string | null;
  departmentId: string | null;
  departmentName: string | null;
  staffCategory: "TEACHING" | "NON_TEACHING";
  bpsScale: string | null;
  officeSection: string | null;
  personalNo: string | null;
  profilePhoto: string | null;
  onOfficialLeave: boolean;
  leaveSummary: string | null;
  status: AttendanceStatus;
  isMarked: boolean;
  verificationMethod: VerificationMethod;
  checkInTime: string | null;
  checkOutTime: string | null;
  remarks: string;
  confidenceScore: number | null;
  hasFace: boolean;
  faceDescriptor: number[] | null;
  hasFingerprint: boolean;
  webauthnCredentialId: string | null;
  fingerprintTemplateId: string | null;
}

interface StaffAnalyticsRow {
  facultyId: string;
  name: string;
  designation: string | null;
  departmentName: string | null;
  staffCategory: "TEACHING" | "NON_TEACHING";
  bpsScale: string | null;
  totalDays: number;
  presentCount: number;
  absentCount: number;
  leaveCount: number;
  percentage: number;
  manualCount: number;
  fingerprintCount: number;
  faceCount: number;
}

export default function StaffAttendancePortal() {
  const { collegeName, collegeLogo, collegeTagline } = useSettings();

  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<"ALL" | "TEACHING" | "NON_TEACHING">("ALL");
  const [departmentFilter, setDepartmentFilter] = useState("ALL");
  const [date, setDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [searchQuery, setSearchQuery] = useState("");

  const [viewTab, setViewTab] = useState<"DAILY" | "ANALYTICS" | "PRINT">("DAILY");
  const [analyticsFrom, setAnalyticsFrom] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  });
  const [analyticsTo, setAnalyticsTo] = useState(() => new Date().toISOString().split("T")[0]);
  const [analyticsRows, setAnalyticsRows] = useState<StaffAnalyticsRow[]>([]);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);

  const [rows, setRows] = useState<StaffAttendanceRow[]>([]);
  const [totals, setTotals] = useState({ all: 0, teaching: 0, nonTeaching: 0 });
  const [policy, setPolicy] = useState<AttendancePolicyConfig>(DEFAULT_ATTENDANCE_POLICY);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error" | ""; text: string }>({
    type: "",
    text: "",
  });

  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [kioskOpen, setKioskOpen] = useState(false);
  const [kioskTab, setKioskTab] = useState<"FACE" | "FINGERPRINT" | "ENROLL">("FACE");
  const [kioskTargetId, setKioskTargetId] = useState<string>("");

  useEffect(() => {
    fetch("/api/departments")
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (Array.isArray(data)) setDepartments(data as DepartmentOption[]);
      })
      .catch(() => {});
  }, []);

  const loadStaffRoster = useCallback(
    async (showSyncFeedback = false) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({
          date,
          category: categoryFilter,
          departmentId: departmentFilter,
        });
        const res = await fetch(`/api/staff-attendance?${qs.toString()}`);
        const json = (await res.json()) as {
          records?: StaffAttendanceRow[];
          policy?: AttendancePolicyConfig;
          totals?: { all: number; teaching: number; nonTeaching: number };
          error?: string;
        };
        if (!res.ok) {
          setFeedback({ type: "error", text: json.error || "Failed to load staff roster." });
          return;
        }
        if (Array.isArray(json.records)) setRows(json.records);
        if (json.policy) setPolicy(json.policy);
        if (json.totals) setTotals(json.totals);
        if (showSyncFeedback) {
          setFeedback({
            type: "success",
            text: `Synced ${json.totals?.all ?? json.records?.length ?? 0} Teaching & Non-Teaching staff records from Faculty Registry.`,
          });
        }
      } catch {
        setFeedback({ type: "error", text: "Network error while loading staff attendance." });
      } finally {
        setLoading(false);
      }
    },
    [date, categoryFilter, departmentFilter]
  );

  const loadAnalytics = useCallback(async () => {
    setLoadingAnalytics(true);
    try {
      const qs = new URLSearchParams({
        mode: "analytics",
        date,
        category: categoryFilter,
        departmentId: departmentFilter,
        from: analyticsFrom,
        to: analyticsTo,
      });
      const res = await fetch(`/api/staff-attendance?${qs.toString()}`);
      const json = (await res.json()) as { analytics?: StaffAnalyticsRow[] };
      if (res.ok && Array.isArray(json.analytics)) {
        setAnalyticsRows(json.analytics);
      }
    } finally {
      setLoadingAnalytics(false);
    }
  }, [date, categoryFilter, departmentFilter, analyticsFrom, analyticsTo]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadStaffRoster(false);
    });
    return () => {
      active = false;
    };
  }, [loadStaffRoster]);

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

  const allowedMethods = useMemo(() => getAllowedMethodsForScope(policy, "STAFF"), [policy]);

  const visibleRows = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.designation || "").toLowerCase().includes(q) ||
        (r.departmentName || "").toLowerCase().includes(q) ||
        (r.bpsScale || "").toLowerCase().includes(q) ||
        (r.personalNo || "").toLowerCase().includes(q)
    );
  }, [rows, searchQuery]);

  const visibleAnalytics = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return analyticsRows;
    return analyticsRows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.designation || "").toLowerCase().includes(q) ||
        (r.departmentName || "").toLowerCase().includes(q)
    );
  }, [analyticsRows, searchQuery]);

  const handleStatusChange = (facultyId: string, status: AttendanceStatus) => {
    const check = canAcceptAttendanceMethod(policy, "STAFF", "MANUAL", status);
    if (!check.allowed) {
      setFeedback({ type: "error", text: check.reason || "Blocked by policy." });
      return;
    }
    setFeedback({ type: "", text: "" });
    const nowTime = new Date().toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
    setRows((prev) =>
      prev.map((r) =>
        r.facultyId === facultyId
          ? {
              ...r,
              status,
              verificationMethod: "MANUAL",
              checkInTime: status === "PRESENT" ? r.checkInTime || nowTime : null,
              confidenceScore: null,
            }
          : r
      )
    );
  };

  const handleMarkAll = (status: AttendanceStatus) => {
    const check = canAcceptAttendanceMethod(policy, "STAFF", "MANUAL", status);
    if (!check.allowed) {
      setFeedback({ type: "error", text: check.reason || "Bulk marking blocked by policy." });
      return;
    }
    const nowTime = new Date().toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
    setRows((prev) =>
      prev.map((r) => {
        if (r.onOfficialLeave && status === "PRESENT") {
          return { ...r, status: "LEAVE", verificationMethod: "MANUAL" };
        }
        return {
          ...r,
          status,
          verificationMethod: "MANUAL",
          checkInTime: status === "PRESENT" ? r.checkInTime || nowTime : null,
          confidenceScore: null,
        };
      })
    );
  };

  const handleSaveStaffAttendance = async () => {
    if (rows.length === 0) return;
    setSaving(true);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch("/api/staff-attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date,
          records: rows.map((r) => ({
            facultyId: r.facultyId,
            status: r.status,
            verificationMethod: r.verificationMethod,
            checkInTime: r.checkInTime,
            checkOutTime: r.checkOutTime,
            remarks: r.remarks,
            confidenceScore: r.confidenceScore,
            staffCategory: r.staffCategory,
          })),
        }),
      });
      const json = (await res.json()) as { success?: boolean; count?: number; error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: json.error || "Failed to save staff attendance." });
      } else {
        setFeedback({
          type: "success",
          text: `Saved attendance register cleanly for ${json.count || rows.length} staff member(s).`,
        });
        await loadStaffRoster(false);
      }
    } catch {
      setFeedback({ type: "error", text: "Network error saving staff attendance." });
    } finally {
      setSaving(false);
    }
  };

  const handleCheckOut = async (row: StaffAttendanceRow) => {
    const res = await fetch("/api/staff-attendance", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        facultyId: row.facultyId,
        date,
        method: row.verificationMethod || "MANUAL",
        status: "PRESENT",
        staffCategory: row.staffCategory,
        action: "CHECKOUT",
      }),
    });
    const json = (await res.json()) as { success?: boolean; time?: string; error?: string };
    if (res.ok) {
      setRows((prev) =>
        prev.map((r) =>
          r.facultyId === row.facultyId
            ? { ...r, checkOutTime: json.time || "Checked Out" }
            : r
        )
      );
    } else {
      setFeedback({ type: "error", text: json.error || "Check-out update blocked." });
    }
  };

  const handleVerifiedBiometricCheckIn = async (params: {
    subjectId: string;
    method: "FACE" | "FINGERPRINT";
    confidenceScore?: number;
  }) => {
    const targetRow = rows.find((r) => r.facultyId === params.subjectId);
    try {
      const res = await fetch("/api/staff-attendance", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          facultyId: params.subjectId,
          date,
          method: params.method,
          status: "PRESENT",
          confidenceScore: params.confidenceScore,
          staffCategory: targetRow?.staffCategory,
          action: "CHECKIN",
        }),
      });
      const json = (await res.json()) as { success?: boolean; time?: string; error?: string };
      if (!res.ok) {
        return { ok: false, error: json.error || "Check-in blocked by policy." };
      }
      setRows((prev) =>
        prev.map((r) =>
          r.facultyId === params.subjectId
            ? {
                ...r,
                status: "PRESENT",
                isMarked: true,
                verificationMethod: params.method,
                checkInTime: json.time || r.checkInTime,
                confidenceScore: params.confidenceScore ?? null,
              }
            : r
        )
      );
      return { ok: true, time: json.time };
    } catch {
      return { ok: false, error: "Network error during staff biometric check-in." };
    }
  };

  const exportCSV = () => {
    const headers =
      viewTab === "ANALYTICS"
        ? ["Name", "Designation", "BPS", "Category", "Department", "Total Days", "Present", "Absent", "Leave", "%", "Manual", "FP", "Face"]
        : ["Name", "Designation", "BPS", "Category", "Department", "Status", "Verification Mode", "Check-In", "Check-Out", "Remarks"];

    const csvRows =
      viewTab === "ANALYTICS"
        ? visibleAnalytics.map((a) => [
            a.name,
            a.designation || "",
            a.bpsScale || "",
            a.staffCategory,
            a.departmentName || "",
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
            r.name,
            r.designation || "",
            r.bpsScale || "",
            r.staffCategory,
            r.departmentName || "",
            r.status,
            r.verificationMethod,
            r.checkInTime || "",
            r.checkOutTime || "",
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
    a.download = `Staff_Attendance_${date}.csv`;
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
        id: r.facultyId,
        name: r.name,
        code: `${r.designation || "Staff"}${r.bpsScale ? ` (${r.bpsScale})` : ""}`,
        subtitle: r.departmentName,
        profilePhoto: r.profilePhoto,
        hasFace: r.hasFace,
        faceDescriptor: r.faceDescriptor,
        hasFingerprint: r.hasFingerprint,
        webauthnCredentialId: r.webauthnCredentialId,
        fingerprintTemplateId: r.fingerprintTemplateId,
        status: r.status,
        isMarked: r.isMarked,
      })),
    [rows]
  );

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

      <PortalPageHeader
        title="Staff & Faculty Attendance"
        subtitle="Auto-synced with Teaching Faculty & Non-Teaching Staff — Manual (A / P / L), Fingerprint & Face Recognition."
        icon={<UserCheck className="w-6 h-6" />}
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
            onClick={() => loadStaffRoster(true)}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Sync Faculty &amp; Staff</span>
          </button>
        </div>
      </PortalPageHeader>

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

      {/* Filter + Kiosk Strip */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200 flex-wrap">
            {[
              { id: "ALL" as const, label: `All Staff (${totals.all})` },
              { id: "TEACHING" as const, label: `Teaching Faculty (${totals.teaching})` },
              { id: "NON_TEACHING" as const, label: `Non-Teaching Staff (${totals.nonTeaching})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                  categoryFilter === tab.id
                    ? "bg-slate-900 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
            <span className="text-slate-400 uppercase text-[10px]">Staff Options:</span>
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

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">
              Department / Office Section
            </label>
            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white"
            >
              <option value="ALL">-- All Departments &amp; Offices --</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">
              Attendance Date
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
              Search Staff / Designation / BPS
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Name, B-17, Clerk, Peon, P#..."
                className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold bg-white"
              />
            </div>
          </div>
        </div>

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
              <span>Face Recognition Kiosk</span>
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
              <span>Fingerprint Scanner</span>
            </button>

            <button
              type="button"
              disabled={rows.length === 0}
              onClick={() => {
                setKioskTab("ENROLL");
                setKioskTargetId(rows[0]?.facultyId || "");
                setKioskOpen(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 shadow-xs disabled:opacity-40 cursor-pointer"
            >
              <UserCheck className="w-4 h-4" />
              <span>Enroll Staff Biometrics</span>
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
              <span>Print Register</span>
            </button>
          </div>
        </div>
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 print:hidden">
        {[
          { label: "Total Staff", val: stats.total, cls: "bg-white border-slate-200 text-slate-900" },
          { label: "Present (P)", val: stats.present, cls: "bg-emerald-50 border-emerald-200 text-emerald-900" },
          { label: "Absent (A)", val: stats.absent, cls: "bg-rose-50 border-rose-200 text-rose-900" },
          { label: "On Leave (L)", val: stats.leave, cls: "bg-amber-50 border-amber-200 text-amber-900" },
          { label: "Bio Verified", val: stats.bioVerified, cls: "bg-indigo-50 border-indigo-200 text-indigo-900" },
          { label: "Staff Turnout", val: `${stats.rate}%`, cls: "bg-slate-900 border-slate-900 text-white" },
        ].map((kpi) => (
          <div key={kpi.label} className={`p-3.5 rounded-2xl border shadow-2xs ${kpi.cls}`}>
            <div className="text-[10px] font-black uppercase tracking-wider opacity-75">
              {kpi.label}
            </div>
            <div className="text-xl font-black mt-0.5">{kpi.val}</div>
          </div>
        ))}
      </div>

      {/* DAILY REGISTER */}
      {viewTab === "DAILY" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden print:hidden">
          {!allowedMethods.manual && (
            <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Strict Policy Active ({PRESET_DEFINITIONS[policy.preset].shortLabel}): Staff Present check-ins require Fingerprint or Face Recognition.
              </span>
            </div>
          )}

          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-black text-slate-700 uppercase tracking-wider">
              Daily Staff Attendance Sheet ({visibleRows.length} Personnel)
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
              Syncing faculty &amp; non-teaching staff roster...
            </div>
          ) : visibleRows.length === 0 ? (
            <div className="py-16 text-center text-sm font-bold text-slate-500">
              No staff or faculty records match the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase text-slate-500">
                    <th className="p-3 w-10 text-center">#</th>
                    <th className="p-3">Staff Member &amp; Biometrics</th>
                    <th className="p-3">Post / BPS / Dept</th>
                    <th className="p-3 text-center w-48">Status (A / P / L)</th>
                    <th className="p-3 text-center">Verification &amp; Time</th>
                    <th className="p-3 w-52">Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row, idx) => (
                    <tr
                      key={row.facultyId}
                      className={`border-b border-slate-100 hover:bg-slate-50/70 ${
                        row.onOfficialLeave ? "bg-amber-50/35" : ""
                      }`}
                    >
                      <td className="p-3 text-center font-bold text-slate-400">{idx + 1}</td>
                      <td className="p-3">
                        <div className="flex items-center gap-2.5">
                          {row.profilePhoto ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={row.profilePhoto}
                              alt={row.name}
                              className="w-10 h-10 rounded-xl object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-xl bg-slate-800 text-white font-black text-xs flex items-center justify-center shrink-0">
                              {row.name.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <div className="font-bold text-slate-900 text-sm flex items-center gap-1.5 flex-wrap">
                              <span>{row.name}</span>
                              {row.onOfficialLeave && (
                                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-300">
                                  On Leave
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 mt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setKioskTab("ENROLL");
                                  setKioskTargetId(row.facultyId);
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
                                  setKioskTargetId(row.facultyId);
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
                        <div className="font-bold text-slate-800">
                          {row.designation || "Faculty / Staff"}
                          {row.bpsScale ? ` (${row.bpsScale})` : ""}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {row.departmentName || "General"} •{" "}
                          <span
                            className={`font-bold ${
                              row.staffCategory === "NON_TEACHING"
                                ? "text-indigo-700"
                                : "text-emerald-700"
                            }`}
                          >
                            {row.staffCategory === "NON_TEACHING" ? "Non-Teaching" : "Teaching"}
                          </span>
                          {row.personalNo ? ` • P#: ${row.personalNo}` : ""}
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
                                onClick={() => handleStatusChange(row.facultyId, btn.val)}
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
                        <div className="flex flex-col items-center gap-1">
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
                          <div className="text-[10px] text-slate-500 font-mono flex items-center gap-1">
                            {row.checkInTime && <span>In: {row.checkInTime}</span>}
                            {row.checkOutTime ? (
                              <span>• Out: {row.checkOutTime}</span>
                            ) : (
                              row.isMarked &&
                              row.status === "PRESENT" && (
                                <button
                                  type="button"
                                  onClick={() => handleCheckOut(row)}
                                  className="text-indigo-600 hover:underline font-sans font-bold ml-1 inline-flex items-center gap-0.5 cursor-pointer"
                                >
                                  <Clock className="w-2.5 h-2.5" />
                                  Check-Out
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="p-3">
                        <input
                          type="text"
                          value={row.remarks}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((item) =>
                                item.facultyId === row.facultyId
                                  ? { ...item, remarks: e.target.value }
                                  : item
                              )
                            )
                          }
                          placeholder={row.status === "LEAVE" ? "Leave details..." : "Optional remark"}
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
                Present (P): {stats.present} • Absent (A): {stats.absent} • Leave (L): {stats.leave}
              </div>
              <button
                type="button"
                onClick={handleSaveStaffAttendance}
                disabled={saving}
                className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-md disabled:opacity-50 cursor-pointer"
              >
                {saving ? "Saving Register..." : "💾 Save Staff Attendance"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ANALYTICS */}
      {viewTab === "ANALYTICS" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden print:hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-black text-slate-800 uppercase tracking-wider">
              Staff Monthly / Range Attendance Summary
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
                Refresh
              </button>
            </div>
          </div>

          {loadingAnalytics ? (
            <div className="py-12 text-center text-xs font-bold text-slate-400">
              Loading staff analytics...
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase text-slate-500">
                    <th className="p-3">#</th>
                    <th className="p-3">Staff Member</th>
                    <th className="p-3">Post / Scale</th>
                    <th className="p-3 text-center">Days</th>
                    <th className="p-3 text-center">P</th>
                    <th className="p-3 text-center">A</th>
                    <th className="p-3 text-center">L</th>
                    <th className="p-3 text-center">Manual / FP / Face</th>
                    <th className="p-3 text-center">%</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleAnalytics.map((a, idx) => (
                    <tr key={a.facultyId} className="border-b border-slate-100">
                      <td className="p-3 text-slate-400 font-bold">{idx + 1}</td>
                      <td className="p-3 font-bold text-slate-900">
                        <div>{a.name}</div>
                        <div className="text-[10px] text-slate-500 font-normal">
                          {a.departmentName || a.staffCategory}
                        </div>
                      </td>
                      <td className="p-3 text-slate-700 font-semibold">
                        {a.designation || "Staff"} {a.bpsScale ? `(${a.bpsScale})` : ""}
                      </td>
                      <td className="p-3 text-center font-bold">{a.totalDays}</td>
                      <td className="p-3 text-center font-black text-emerald-700">{a.presentCount}</td>
                      <td className="p-3 text-center font-black text-rose-700">{a.absentCount}</td>
                      <td className="p-3 text-center font-black text-amber-700">{a.leaveCount}</td>
                      <td className="p-3 text-center font-mono text-[11px]">
                        {a.manualCount} / {a.fingerprintCount} / {a.faceCount}
                      </td>
                      <td className="p-3 text-center font-black">{a.percentage}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* PRINTABLE REGISTER */}
      <div className={viewTab === "PRINT" ? "block" : "hidden print:block"}>
        <OfficialAttendancePrintSheet
          subjectType="STAFF"
          reportMode={viewTab === "ANALYTICS" ? "ANALYTICS" : "DAILY"}
          collegeName={collegeName}
          collegeLogo={collegeLogo}
          collegeTagline={collegeTagline}
          reportTitle="OFFICIAL STAFF & FACULTY ATTENDANCE REGISTER"
          scopeSubtitle={
            categoryFilter === "ALL"
              ? "Teaching Faculty & Non-Teaching Staff"
              : categoryFilter === "TEACHING"
                ? "Teaching Faculty Roster"
                : "Non-Teaching / Admin Staff Roster"
          }
          dateLabel={
            viewTab === "ANALYTICS" ? `Period: ${analyticsFrom} to ${analyticsTo}` : `Date: ${date}`
          }
          dailyRows={visibleRows.map((r) => ({
            id: r.facultyId,
            code: `${r.designation || "Staff"}${r.bpsScale ? ` (${r.bpsScale})` : ""}`,
            name: r.name,
            secondary: r.departmentName,
            status: r.status,
            verificationMethod: r.verificationMethod,
            checkInTime: r.checkInTime,
            remarks: r.remarks,
          }))}
          analyticsRows={visibleAnalytics.map((a) => ({
            id: a.facultyId,
            code: `${a.designation || "Staff"}${a.bpsScale ? ` (${a.bpsScale})` : ""}`,
            name: a.name,
            secondary: a.departmentName,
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
          subjectType="STAFF"
          initialTab={kioskTab}
          initialSubjectId={kioskTargetId}
          roster={kioskRoster}
          policy={policy}
          onVerifiedCheckIn={handleVerifiedBiometricCheckIn}
          onBiometricsUpdated={() => loadStaffRoster(false)}
        />
      )}
    </div>
  );
}
