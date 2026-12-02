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
  BookOpen,
  Lock,
  Unlock,
  Clock,
  UserCog,
} from "lucide-react";
import { PortalPageHeader } from "@/components/common/PortalPageHeader";
import { useSettings } from "@/lib/useSettings";
import AttendancePolicyModal from "@/components/attendance/AttendancePolicyModal";
import BiometricKioskModal, { BiometricRosterSubject } from "@/components/attendance/BiometricKioskModal";
import ConcernedFacultyAuthModal, {
  FacultyAuthTarget,
} from "@/components/attendance/ConcernedFacultyAuthModal";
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

type ProgramOption = {
  id: string;
  name: string;
  educationLevel: string;
  groups?: Array<{ id: string; name: string; subjects?: Array<{ id: string; name: string; code?: string | null }> }>;
};
type GroupOption = { id: string; name: string; programId: string };
type CourseOption = {
  id: string;
  title: string;
  code: string;
  semester: number;
  programId: string;
  session: string;
  facultyId?: string | null;
};

interface ClassTimetableSlot {
  id: string;
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  status: string;
  classSectionId: string | null;
}

interface ClassAttendanceItem {
  classKey: string;
  educationLevel: "BS" | "INTERMEDIATE";
  programId: string;
  programName: string;
  departmentId: string | null;
  departmentName: string | null;
  session: string;
  semester: number | null;
  courseId: string | null;
  courseTitle: string;
  courseCode: string;
  subjectId: string | null;
  groupId: string | null;
  groupName: string | null;
  facultyId: string | null;
  facultyUserId: string | null;
  facultyName: string | null;
  facultyEmail: string | null;
  facultyDesignation: string | null;
  facultyHasFace: boolean;
  facultyHasFingerprint: boolean;
  facultyWebauthnCredentialId: string | null;
  facultyFingerprintTemplateId: string | null;
  timetableSlots: ClassTimetableSlot[];
  scheduleLabel: string;
}

interface FacultyDirItem {
  id: string;
  name: string;
  email: string;
  designation: string | null;
  departmentName: string | null;
}

interface ClassContextMeta {
  courseId: string | null;
  subjectId: string | null;
  timetableId: string | null;
  courseTitle: string | null;
  programId: string | null;
  programName: string | null;
  concernedFaculty: {
    id: string;
    userId: string;
    name: string;
    email: string;
    designation: string | null;
    departmentName: string | null;
  } | null;
  canMarkAttendance: boolean;
  requiresFacultyAuth: boolean;
  requiresClassSelection?: boolean;
  markBlockReason: string | null;
  actingFacultyName: string | null;
}

interface StoredFacultyAuth {
  token: string;
  expiresAt: number;
  facultyName: string;
  via: string;
}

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
  markedBy?: string | null;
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

const TOKEN_STORAGE_KEY = "cms_faculty_attendance_tokens_v1";

function loadInitialTokens(): Record<string, StoredFacultyAuth> {
  if (typeof window === "undefined") return {};
  try {
    const raw = sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, StoredFacultyAuth>;
    const now = Date.now();
    const cleaned: Record<string, StoredFacultyAuth> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && v.token && v.expiresAt > now) {
        cleaned[k] = v;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

export default function StudentAttendancePortal({
  defaultEducationLevel = "BS",
  lockEducationLevel = false,
  title = "Student Attendance System",
  subtitle = "Class-Wise Attendance by Concerned Faculty ID — Manual (A / P / L), Fingerprint Biometric & Live Face Recognition.",
}: StudentAttendancePortalProps) {
  const { collegeName, collegeLogo, collegeTagline } = useSettings();
  const [educationLevel, setEducationLevel] = useState<"BS" | "INTERMEDIATE">(defaultEducationLevel);

  // Catalog Filters
  const [allPrograms, setAllPrograms] = useState<ProgramOption[]>([]);
  const [groups, setGroups] = useState<GroupOption[]>([]);
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [sessions, setSessions] = useState<string[]>([]);

  // Class-Wise & Faculty State
  const [classesLoaded, setClassesLoaded] = useState(false);
  const [isFacultyUser, setIsFacultyUser] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [currentFaculty, setCurrentFaculty] = useState<{
    id: string;
    userId: string;
    name: string;
    email: string;
    designation: string | null;
  } | null>(null);
  const [classCatalog, setClassCatalog] = useState<ClassAttendanceItem[]>([]);
  const [facultyDirectory, setFacultyDirectory] = useState<FacultyDirItem[]>([]);
  const [selectedFacultyFilter, setSelectedFacultyFilter] = useState("ALL");
  const [selectedClassKey, setSelectedClassKey] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [selectedTimetableId, setSelectedTimetableId] = useState("");
  const [assignFacultyDraft, setAssignFacultyDraft] = useState("");
  const [assigningFaculty, setAssigningFaculty] = useState(false);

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
    const d = new Date();
    d.setDate(1);
    return d.toISOString().split("T")[0];
  });
  const [analyticsTo, setAnalyticsTo] = useState(() => new Date().toISOString().split("T")[0]);
  const [analyticsRows, setAnalyticsRows] = useState<StudentAnalyticsRow[]>([]);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);

  // Roster & Statuses
  const [rows, setRows] = useState<StudentAttendanceRow[]>([]);
  const [policy, setPolicy] = useState<AttendancePolicyConfig>(DEFAULT_ATTENDANCE_POLICY);
  const [classContextMeta, setClassContextMeta] = useState<ClassContextMeta | null>(null);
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

  // Faculty Inline Authorization Tokens
  const [facultyTokens, setFacultyTokens] = useState<Record<string, StoredFacultyAuth>>(() =>
    loadInitialTokens()
  );
  const [facultyAuthModalOpen, setFacultyAuthModalOpen] = useState(false);
  const [pendingActionAfterAuth, setPendingActionAfterAuth] = useState<
    null | "SAVE_SHEET" | "OPEN_FACE" | "OPEN_FINGERPRINT"
  >(null);

  // Modals
  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [kioskOpen, setKioskOpen] = useState(false);
  const [kioskTab, setKioskTab] = useState<"FACE" | "FINGERPRINT" | "ENROLL">("FACE");
  const [kioskTargetId, setKioskTargetId] = useState<string>("");

  const applyClassSelection = useCallback((cls: ClassAttendanceItem) => {
    setSelectedClassKey(cls.classKey);
    setSelectedProgram(cls.programId);
    setSelectedSession(cls.session || "ALL");
    setSelectedSemester(cls.semester ? String(cls.semester) : "0");
    setSelectedCourse(cls.courseId || "DAILY_CLASS");
    setSelectedSubjectId(cls.subjectId || "");
    setSelectedGroup(cls.groupId || "ALL");
    setSelectedTimetableId("");
    setAssignFacultyDraft(cls.facultyId || "");
  }, []);

  const loadCatalogsAndClasses = useCallback(
    async (lvl: "BS" | "INTERMEDIATE", autoSelectFirst = false) => {
      try {
        const [pRes, cRes, sRes, clsRes] = await Promise.all([
          fetch("/api/programs"),
          fetch("/api/courses"),
          fetch("/api/settings"),
          fetch(`/api/attendance/classes?educationLevel=${lvl}`),
        ]);

        if (pRes.ok) {
          const data = (await pRes.json()) as ProgramOption[];
          setAllPrograms(data);
          const derivedGroups: GroupOption[] = [];
          for (const p of data) {
            if (Array.isArray(p.groups)) {
              for (const g of p.groups) {
                derivedGroups.push({ id: g.id, name: g.name, programId: p.id });
              }
            }
          }
          setGroups(derivedGroups);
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

        if (clsRes.ok) {
          const clsJson = (await clsRes.json()) as {
            isFacultyUser?: boolean;
            isAdmin?: boolean;
            currentFaculty?: typeof currentFaculty;
            classes?: ClassAttendanceItem[];
            facultyDirectory?: FacultyDirItem[];
          };
          const list = Array.isArray(clsJson.classes) ? clsJson.classes : [];
          setIsFacultyUser(Boolean(clsJson.isFacultyUser));
          setIsAdmin(Boolean(clsJson.isAdmin));
          setCurrentFaculty(clsJson.currentFaculty || null);
          setClassCatalog(list);
          setFacultyDirectory(Array.isArray(clsJson.facultyDirectory) ? clsJson.facultyDirectory : []);

          if (clsJson.isFacultyUser && clsJson.currentFaculty) {
            setSelectedFacultyFilter(clsJson.currentFaculty.id);
          }

          if (autoSelectFirst && list.length > 0) {
            applyClassSelection(list[0]);
          }
        }
      } catch (err) {
        console.error("Failed to initialize class attendance catalogs:", err);
      } finally {
        setClassesLoaded(true);
      }
    },
    [applyClassSelection]
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadCatalogsAndClasses(educationLevel, true);
    });
    return () => {
      active = false;
    };
  }, [educationLevel, loadCatalogsAndClasses]);

  const activeClassItem = useMemo(() => {
    if (selectedClassKey) {
      const byKey = classCatalog.find((c) => c.classKey === selectedClassKey);
      if (byKey) return byKey;
    }
    if (selectedCourse && selectedCourse !== "DAILY_CLASS") {
      return classCatalog.find((c) => c.courseId === selectedCourse) || null;
    }
    if (selectedSubjectId) {
      return classCatalog.find((c) => c.subjectId === selectedSubjectId) || null;
    }
    return null;
  }, [classCatalog, selectedClassKey, selectedCourse, selectedSubjectId]);

  const targetConcernedFacultyId =
    classContextMeta?.concernedFaculty?.id || activeClassItem?.facultyId || "";

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  const activeFacultyAuth = useMemo(() => {
    if (!targetConcernedFacultyId) return null;
    const entry = facultyTokens[targetConcernedFacultyId];
    if (!entry || entry.expiresAt <= nowMs) return null;
    return entry;
  }, [targetConcernedFacultyId, facultyTokens, nowMs]);

  const activeAuthToken = activeFacultyAuth?.token || "";

  const buildQueryParams = useCallback(
    (extra: Record<string, string> = {}) => {
      const params = new URLSearchParams({
        educationLevel,
        date,
        programId: selectedProgram,
        session: selectedSession,
        semester: selectedSemester,
        courseId: selectedCourse,
        subjectId: selectedSubjectId,
        timetableId: selectedTimetableId,
        facultyId: targetConcernedFacultyId,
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
      selectedSubjectId,
      selectedTimetableId,
      targetConcernedFacultyId,
      selectedGroup,
    ]
  );

  const loadRoster = useCallback(
    async (forceSync = false) => {
      if (!classesLoaded) return;
      setLoading(true);
      if (forceSync) setFeedback({ type: "", text: "" });
      try {
        const qs = buildQueryParams({
          sync: forceSync || autoSyncRef.current ? "true" : "false",
        });
        const headers: Record<string, string> = activeAuthToken
          ? { "x-faculty-auth-token": activeAuthToken }
          : {};
        const res = await fetch(`/api/attendance?${qs}`, { headers });
        const json = (await res.json()) as {
          records?: StudentAttendanceRow[];
          policy?: AttendancePolicyConfig;
          classContext?: ClassContextMeta;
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
        if (json.classContext) {
          setClassContextMeta(json.classContext);
        }
        if (json.syncSummary && json.syncSummary.syncedStudentsCount > 0) {
          setSyncNotice(
            `Auto-Synced ${json.syncSummary.syncedStudentsCount} newly approved admission(s) & ${json.syncSummary.syncedEnrollmentsCount} course enrollment(s).`
          );
        } else if (forceSync) {
          setSyncNotice("Admissions & Class Enrollment synced — roster is up to date.");
        }
      } catch {
        setFeedback({ type: "error", text: "Network error while loading attendance roster." });
      } finally {
        setLoading(false);
      }
    },
    [classesLoaded, buildQueryParams, activeAuthToken]
  );

  const loadAnalytics = useCallback(async () => {
    if (!classesLoaded) return;
    setLoadingAnalytics(true);
    try {
      const qs = buildQueryParams({
        mode: "analytics",
        from: analyticsFrom,
        to: analyticsTo,
        sync: "false",
      });
      const headers: Record<string, string> = activeAuthToken
        ? { "x-faculty-auth-token": activeAuthToken }
        : {};
      const res = await fetch(`/api/attendance?${qs}`, { headers });
      const json = (await res.json()) as { analytics?: StudentAnalyticsRow[]; error?: string };
      if (res.ok && Array.isArray(json.analytics)) {
        setAnalyticsRows(json.analytics);
      }
    } finally {
      setLoadingAnalytics(false);
    }
  }, [classesLoaded, buildQueryParams, analyticsFrom, analyticsTo, activeAuthToken]);

  useEffect(() => {
    if (!classesLoaded) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadRoster(false);
    });
    return () => {
      active = false;
    };
  }, [classesLoaded, loadRoster]);

  useEffect(() => {
    if (viewTab !== "ANALYTICS" || !classesLoaded) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAnalytics();
    });
    return () => {
      active = false;
    };
  }, [viewTab, classesLoaded, loadAnalytics]);

  const allowedMethods = useMemo(() => getAllowedMethodsForScope(policy, "STUDENT"), [policy]);

  const filteredPrograms = useMemo(() => {
    const base = allPrograms.filter((p) => p.educationLevel === educationLevel);
    if (!isFacultyUser) return base;
    const myProgIds = new Set(classCatalog.map((c) => c.programId));
    return base.filter((p) => myProgIds.has(p.id));
  }, [allPrograms, educationLevel, isFacultyUser, classCatalog]);

  const filteredGroups = useMemo(
    () =>
      selectedProgram !== "ALL"
        ? groups.filter((g) => g.programId === selectedProgram)
        : groups,
    [groups, selectedProgram]
  );

  const filteredCourses = useMemo(() => {
    if (isFacultyUser) {
      const myCourseIds = new Set(classCatalog.map((c) => c.courseId).filter(Boolean));
      return courses.filter((c) => {
        if (!myCourseIds.has(c.id)) return false;
        if (selectedProgram !== "ALL" && c.programId !== selectedProgram) return false;
        if (selectedSemester !== "0" && String(c.semester) !== selectedSemester) return false;
        if (selectedSession !== "ALL" && c.session !== selectedSession) return false;
        return true;
      });
    }
    return courses.filter((c) => {
      if (selectedProgram !== "ALL" && c.programId !== selectedProgram) return false;
      if (selectedSemester !== "0" && String(c.semester) !== selectedSemester) return false;
      if (selectedSession !== "ALL" && c.session !== selectedSession) return false;
      if (selectedFacultyFilter !== "ALL") {
        const matchingClass = classCatalog.find(
          (cl) => cl.courseId === c.id && cl.facultyId === selectedFacultyFilter
        );
        if (!matchingClass && c.facultyId !== selectedFacultyFilter) return false;
      }
      return true;
    });
  }, [
    courses,
    isFacultyUser,
    classCatalog,
    selectedProgram,
    selectedSemester,
    selectedSession,
    selectedFacultyFilter,
  ]);

  const visibleClassCards = useMemo(() => {
    return classCatalog.filter((c) => {
      if (selectedFacultyFilter !== "ALL" && c.facultyId !== selectedFacultyFilter) return false;
      if (selectedProgram !== "ALL" && c.programId !== selectedProgram) return false;
      if (selectedSemester !== "0" && String(c.semester || 0) !== selectedSemester) return false;
      if (selectedSession !== "ALL" && c.session !== "ALL" && c.session !== selectedSession) {
        return false;
      }
      return true;
    });
  }, [classCatalog, selectedFacultyFilter, selectedProgram, selectedSemester, selectedSession]);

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

  const handleAssignConcernedFaculty = async () => {
    const targetCourseId = selectedCourse !== "DAILY_CLASS" ? selectedCourse : "";
    const targetSubjId = selectedSubjectId;
    if (!targetCourseId && !targetSubjId) return;
    setAssigningFaculty(true);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch("/api/attendance/classes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: targetCourseId || undefined,
          subjectId: targetSubjId || undefined,
          facultyId: assignFacultyDraft || null,
        }),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: json.error || "Could not assign faculty." });
      } else {
        setFeedback({
          type: "success",
          text: "Concerned Faculty linked cleanly to this class.",
        });
        await loadCatalogsAndClasses(educationLevel, false);
        await loadRoster(false);
      }
    } finally {
      setAssigningFaculty(false);
    }
  };

  const getFacultyAuthTarget = (): FacultyAuthTarget | null => {
    const metaFac = classContextMeta?.concernedFaculty;
    const item = activeClassItem;
    const id = metaFac?.id || item?.facultyId;
    const name = metaFac?.name || item?.facultyName;
    const email = metaFac?.email || item?.facultyEmail;
    if (!id || !name || !email) return null;
    return {
      id,
      userId: metaFac?.userId || item?.facultyUserId || undefined,
      name,
      email,
      designation: metaFac?.designation || item?.facultyDesignation || null,
      hasFace: item?.facultyHasFace ?? false,
      hasFingerprint: item?.facultyHasFingerprint ?? false,
      webauthnCredentialId: item?.facultyWebauthnCredentialId || null,
      fingerprintTemplateId: item?.facultyFingerprintTemplateId || null,
    };
  };

  const ensureFacultyAuthorizedForAction = (
    action: "SAVE_SHEET" | "OPEN_FACE" | "OPEN_FINGERPRINT"
  ): boolean => {
    if (!classContextMeta || classContextMeta.canMarkAttendance) {
      return true;
    }
    const target = getFacultyAuthTarget();
    if (!target) {
      setFeedback({
        type: "error",
        text:
          classContextMeta.markBlockReason ||
          "Assign a Concerned Faculty member to this class first before marking attendance.",
      });
      return false;
    }
    setPendingActionAfterAuth(action);
    setFacultyAuthModalOpen(true);
    return false;
  };

  const performSaveSheet = useCallback(
    async (overrideToken?: string) => {
      if (rows.length === 0) return;
      setSaving(true);
      setFeedback({ type: "", text: "" });
      try {
        const tokenToSend = overrideToken || activeAuthToken;
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          ...(tokenToSend ? { "x-faculty-auth-token": tokenToSend } : {}),
        };
        const res = await fetch("/api/attendance", {
          method: "POST",
          headers,
          body: JSON.stringify({
            educationLevel,
            date,
            courseId: selectedCourse,
            subjectId: selectedSubjectId || null,
            timetableId: selectedTimetableId || null,
            facultyId: targetConcernedFacultyId || null,
            facultyAuthToken: tokenToSend || undefined,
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
        const json = (await res.json()) as {
          success?: boolean;
          count?: number;
          markedBy?: string;
          requiresFacultyAuth?: boolean;
          error?: string;
        };
        if (!res.ok) {
          setFeedback({ type: "error", text: json.error || "Failed to save student attendance." });
          if (json.requiresFacultyAuth && getFacultyAuthTarget()) {
            setPendingActionAfterAuth("SAVE_SHEET");
            setFacultyAuthModalOpen(true);
          }
        } else {
          setFeedback({
            type: "success",
            text: `Saved attendance for ${json.count || rows.length} student(s)${json.markedBy ? ` — Authorized by ${json.markedBy}` : ""}.`,
          });
          await loadRoster(false);
        }
      } catch {
        setFeedback({ type: "error", text: "Network error while saving attendance." });
      } finally {
        setSaving(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      rows,
      activeAuthToken,
      educationLevel,
      date,
      selectedCourse,
      selectedSubjectId,
      selectedTimetableId,
      targetConcernedFacultyId,
      selectedProgram,
      selectedSession,
      selectedSemester,
      selectedGroup,
      loadRoster,
    ]
  );

  const handleSaveSheet = async () => {
    if (!ensureFacultyAuthorizedForAction("SAVE_SHEET")) return;
    await performSaveSheet();
  };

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

  const handleVerifiedBiometricCheckIn = async (params: {
    subjectId: string;
    method: "FACE" | "FINGERPRINT";
    confidenceScore?: number;
  }) => {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...(activeAuthToken ? { "x-faculty-auth-token": activeAuthToken } : {}),
      };
      const res = await fetch("/api/attendance", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          studentId: params.subjectId,
          educationLevel,
          date,
          courseId: selectedCourse,
          subjectId: selectedSubjectId || null,
          timetableId: selectedTimetableId || null,
          facultyId: targetConcernedFacultyId || null,
          facultyAuthToken: activeAuthToken || undefined,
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
        markedBy?: string;
        error?: string;
      };
      if (!res.ok) {
        return { ok: false, error: json.error || "Verification rejected." };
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
                markedBy: json.markedBy || r.markedBy,
              }
            : r
        )
      );
      return { ok: true, time: json.checkInTime };
    } catch {
      return { ok: false, error: "Network error during biometric check-in." };
    }
  };

  const handleFacultyAuthenticated = async (result: {
    facultyId: string;
    facultyName: string;
    token: string;
    expiresAt: number;
    via: string;
  }) => {
    const nextMap: Record<string, StoredFacultyAuth> = {
      ...facultyTokens,
      [result.facultyId]: {
        token: result.token,
        expiresAt: result.expiresAt,
        facultyName: result.facultyName,
        via: result.via,
      },
    };
    setFacultyTokens(nextMap);
    try {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(nextMap));
    } catch {}

    setFeedback({
      type: "success",
      text: `Concerned Faculty ID verified: ${result.facultyName} (${result.via}).`,
    });

    const nextAction = pendingActionAfterAuth;
    setPendingActionAfterAuth(null);

    if (nextAction === "SAVE_SHEET") {
      await performSaveSheet(result.token);
    } else if (nextAction === "OPEN_FACE") {
      setKioskTab("FACE");
      setKioskTargetId("");
      setKioskOpen(true);
    } else if (nextAction === "OPEN_FINGERPRINT") {
      setKioskTab("FINGERPRINT");
      setKioskTargetId("");
      setKioskOpen(true);
    }
  };

  const handleLockFacultyToken = (facId: string) => {
    const next = { ...facultyTokens };
    delete next[facId];
    setFacultyTokens(next);
    try {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  };

  const exportCSV = () => {
    const headers =
      viewTab === "ANALYTICS"
        ? [
            "Roll No",
            "Student Name",
            "Program",
            "Sem",
            "Session",
            "Total Classes",
            "Present",
            "Absent",
            "Leave",
            "Percentage",
            "Manual",
            "Fingerprint",
            "Face",
          ]
        : [
            "Roll No",
            "Student Name",
            "Program",
            "Subject",
            "Concerned Faculty",
            "Status (P/A/L)",
            "Verification Mode",
            "Time",
            "Marked By",
            "Remarks",
          ];

    const subjLabel =
      activeClassItem?.courseTitle ||
      classContextMeta?.courseTitle ||
      (selectedCourse !== "DAILY_CLASS"
        ? courses.find((c) => c.id === selectedCourse)?.title || "Class"
        : "Daily Register");
    const facLabel =
      classContextMeta?.concernedFaculty?.name || activeClassItem?.facultyName || "All";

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
            subjLabel,
            facLabel,
            r.status,
            r.verificationMethod,
            r.checkInTime || "",
            r.markedBy || "",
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
  const concernedFacDisplay = classContextMeta?.concernedFaculty ||
    (activeClassItem?.facultyId
      ? {
          id: activeClassItem.facultyId,
          name: activeClassItem.facultyName || "Assigned Faculty",
          designation: activeClassItem.facultyDesignation,
          email: activeClassItem.facultyEmail || "",
        }
      : null);

  const subjectDisplay =
    activeClassItem
      ? `${activeClassItem.courseTitle} (${activeClassItem.courseCode})`
      : selectedCourseObj
        ? `${selectedCourseObj.title} (${selectedCourseObj.code})`
        : "Daily Class Register";

  const scopeLabel = [
    educationLevel,
    selectedProgramObj?.name || activeClassItem?.programName || "All Programs",
    selectedSession !== "ALL" ? `Session ${selectedSession}` : "All Sessions",
    selectedSemester !== "0" ? `Sem ${selectedSemester}` : null,
    subjectDisplay,
  ]
    .filter(Boolean)
    .join(" • ");

  const authTargetForModal = getFacultyAuthTarget();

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
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200">
              Policy: {PRESET_DEFINITIONS[policy.preset].shortLabel}
            </span>
            {policy.requireConcernedFacultyAuth && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-indigo-50 text-indigo-800 border border-indigo-200">
                Faculty-ID Locked
              </span>
            )}
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {!isFacultyUser && (
            <button
              type="button"
              onClick={() => setPolicyModalOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5 text-emerald-400" />
              <span>Verification Mode</span>
            </button>
          )}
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

      {/* Concerned Faculty Identity & Authorization Banner */}
      {isFacultyUser && currentFaculty && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="font-black text-sm">
                Faculty Session Active: {currentFaculty.name}
                {currentFaculty.designation ? ` (${currentFaculty.designation})` : ""}
              </div>
              <div className="text-[11px] text-emerald-800 font-semibold">
                Showing only your assigned classes ({classCatalog.length}). Attendance marked via Manual A/P/L, Fingerprint, or Face is signed with your Faculty ID.
              </div>
            </div>
          </div>
        </div>
      )}

      {!isFacultyUser && concernedFacDisplay && (
        <div
          className={`p-3.5 rounded-2xl border text-xs flex flex-wrap items-center justify-between gap-3 print:hidden ${
            classContextMeta?.canMarkAttendance
              ? "bg-emerald-50 border-emerald-200 text-emerald-950"
              : "bg-amber-50 border-amber-300 text-amber-950"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                classContextMeta?.canMarkAttendance
                  ? "bg-emerald-600 text-white"
                  : "bg-amber-600 text-white"
              }`}
            >
              {classContextMeta?.canMarkAttendance ? (
                <Unlock className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <div>
              <div className="font-black text-sm flex flex-wrap items-center gap-2">
                <span>
                  Concerned Faculty: {concernedFacDisplay.name}
                  {concernedFacDisplay.designation ? ` (${concernedFacDisplay.designation})` : ""}
                </span>
                {activeFacultyAuth && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-black">
                    Verified ({activeFacultyAuth.via})
                  </span>
                )}
              </div>
              <div className="text-[11px] font-semibold opacity-90">
                {classContextMeta?.canMarkAttendance
                  ? `Class unlocked for Manual A/P/L, Fingerprint & Face Attendance${classContextMeta.actingFacultyName ? ` (${classContextMeta.actingFacultyName})` : ""}.`
                  : classContextMeta?.markBlockReason ||
                    `Verify ${concernedFacDisplay.name}'s Faculty ID (Password, Face, or Fingerprint) to apply attendance for this class.`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activeFacultyAuth ? (
              <button
                type="button"
                onClick={() => handleLockFacultyToken(concernedFacDisplay.id)}
                className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Lock Faculty Session</span>
              </button>
            ) : (
              authTargetForModal && (
                <button
                  type="button"
                  onClick={() => {
                    setPendingActionAfterAuth(null);
                    setFacultyAuthModalOpen(true);
                  }}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Verify {concernedFacDisplay.name}&apos;s Faculty ID</span>
                </button>
              )
            )}
          </div>
        </div>
      )}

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

      {/* Class-Wise Assignment Selector Strip */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-indigo-600" />
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-800">
              Class-Wise Attendance Register (Program • Subject • Concerned Faculty)
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isFacultyUser && facultyDirectory.length > 0 && (
              <select
                value={selectedFacultyFilter}
                onChange={(e) => setSelectedFacultyFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold text-slate-800"
              >
                <option value="ALL">-- All Teachers / Faculty --</option>
                {facultyDirectory.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                    {f.departmentName ? ` (${f.departmentName})` : ""}
                  </option>
                ))}
              </select>
            )}
            {!isFacultyUser && (
              <button
                type="button"
                onClick={() => {
                  setSelectedClassKey("");
                  setSelectedCourse("DAILY_CLASS");
                  setSelectedSubjectId("");
                  setSelectedTimetableId("");
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                  selectedCourse === "DAILY_CLASS" && !selectedSubjectId
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                }`}
              >
                General Daily Register
              </button>
            )}
          </div>
        </div>

        {visibleClassCards.length === 0 ? (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 font-semibold">
            {isFacultyUser
              ? "No classes/courses are currently assigned to your Faculty ID. Ask Academic Admin to assign you on Course or Timetable."
              : "No timetable/course classes match the current filter. Select a Program & Course below or assign Faculty to a course."}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 max-h-56 overflow-y-auto pr-1">
            {visibleClassCards.map((cls) => {
              const isActive =
                selectedClassKey === cls.classKey ||
                (!selectedClassKey &&
                  ((cls.courseId && cls.courseId === selectedCourse) ||
                    (cls.subjectId && cls.subjectId === selectedSubjectId)));
              return (
                <button
                  key={cls.classKey}
                  type="button"
                  onClick={() => applyClassSelection(cls)}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    isActive
                      ? "bg-indigo-50 border-indigo-600 ring-2 ring-indigo-500/20 shadow-2xs"
                      : "bg-slate-50/70 border-slate-200 hover:bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-indigo-700 bg-indigo-100 px-2 py-0.5 rounded-md">
                      {cls.programName}
                      {cls.semester ? ` • Sem ${cls.semester}` : cls.groupName ? ` • ${cls.groupName}` : ""}
                    </span>
                    <span className="text-[10px] font-mono font-bold text-slate-500">
                      {cls.courseCode}
                    </span>
                  </div>
                  <div className="font-black text-xs text-slate-900 mt-1.5 line-clamp-1">
                    {cls.courseTitle}
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-1.5 text-[11px]">
                    <span
                      className={`font-bold ${
                        cls.facultyName ? "text-emerald-700" : "text-rose-600"
                      }`}
                    >
                      {cls.facultyName ? `Faculty: ${cls.facultyName}` : "No Faculty Assigned"}
                    </span>
                    {cls.timetableSlots.length > 0 && (
                      <span className="text-[10px] text-slate-500 flex items-center gap-0.5 shrink-0">
                        <Clock className="w-3 h-3" />
                        {cls.timetableSlots.length} slot(s)
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Inline Admin Concerned-Faculty Assignment Tool when a class/course has or needs a teacher */}
        {isAdmin && (selectedCourse !== "DAILY_CLASS" || Boolean(selectedSubjectId)) && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-slate-600 font-semibold">
              <UserCog className="w-4 h-4 text-indigo-600" />
              <span>
                Concerned Faculty for{" "}
                <strong className="text-slate-900">{subjectDisplay}</strong>:
              </span>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={assignFacultyDraft || targetConcernedFacultyId || ""}
                onChange={(e) => setAssignFacultyDraft(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold"
              >
                <option value="">-- Unassigned --</option>
                {facultyDirectory.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                    {f.designation ? ` (${f.designation})` : ""}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={assigningFaculty}
                onClick={handleAssignConcernedFaculty}
                className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer"
              >
                {assigningFaculty ? "Assigning..." : "Assign Teacher"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Policy & Filter Controls Card */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4 print:hidden">
        {/* Level Switcher + Accepted Mode Pills */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          {!lockEducationLevel ? (
            <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
              {(["BS", "INTERMEDIATE"] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => {
                    setEducationLevel(lvl);
                    setSelectedClassKey("");
                    setSelectedProgram("ALL");
                    setSelectedCourse("DAILY_CLASS");
                    setSelectedSubjectId("");
                    setSelectedTimetableId("");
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

        {/* Cohort & Subject Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">
              Program
            </label>
            <select
              value={selectedProgram}
              onChange={(e) => {
                setSelectedProgram(e.target.value);
                setSelectedClassKey("");
                setSelectedCourse("DAILY_CLASS");
                setSelectedSubjectId("");
                setSelectedTimetableId("");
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
                    setSelectedClassKey("");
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
                    setSelectedClassKey("");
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
                  Subject / Course
                </label>
                <select
                  value={selectedCourse}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedCourse(val);
                    setSelectedTimetableId("");
                    const match =
                      classCatalog.find(
                        (c) =>
                          c.courseId === val &&
                          (selectedFacultyFilter === "ALL" || c.facultyId === selectedFacultyFilter)
                      ) || classCatalog.find((c) => c.courseId === val);
                    if (match) {
                      setSelectedClassKey(match.classKey);
                      setAssignFacultyDraft(match.facultyId || "");
                    } else {
                      setSelectedClassKey("");
                    }
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white"
                >
                  {!isFacultyUser && (
                    <option value="DAILY_CLASS">Daily Class Register (All Courses)</option>
                  )}
                  {filteredCourses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : (
            <div className="sm:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">
                  Group / Section
                </label>
                <select
                  value={selectedGroup}
                  onChange={(e) => {
                    setSelectedGroup(e.target.value);
                    setSelectedSubjectId("");
                    setSelectedClassKey("");
                  }}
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
              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">
                  Intermediate Subject
                </label>
                <select
                  value={selectedSubjectId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedSubjectId(val);
                    const match =
                      classCatalog.find(
                        (c) =>
                          c.subjectId === val &&
                          (selectedFacultyFilter === "ALL" || c.facultyId === selectedFacultyFilter)
                      ) || classCatalog.find((c) => c.subjectId === val);
                    if (match) {
                      setSelectedClassKey(match.classKey);
                      setAssignFacultyDraft(match.facultyId || "");
                    } else {
                      setSelectedClassKey("");
                    }
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white"
                >
                  <option value="">-- Daily Roll Call --</option>
                  {classCatalog
                    .filter(
                      (c) =>
                        c.educationLevel === "INTERMEDIATE" &&
                        c.subjectId &&
                        (selectedProgram === "ALL" || c.programId === selectedProgram) &&
                        (selectedGroup === "ALL" || c.groupId === selectedGroup)
                    )
                    .map((c) => (
                      <option key={c.classKey} value={c.subjectId!}>
                        {c.courseTitle} {c.facultyName ? `(${c.facultyName})` : ""}
                      </option>
                    ))}
                </select>
              </div>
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
              {activeClassItem && activeClassItem.timetableSlots.length > 0
                ? "Lecture Slot"
                : "Search Student"}
            </label>
            {activeClassItem && activeClassItem.timetableSlots.length > 0 ? (
              <select
                value={selectedTimetableId}
                onChange={(e) => setSelectedTimetableId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white"
              >
                <option value="">All Today / Course Lecture</option>
                {activeClassItem.timetableSlots.map((slot) => (
                  <option key={slot.id} value={slot.id}>
                    {slot.dayOfWeek} ({slot.startTime}-{slot.endTime})
                  </option>
                ))}
              </select>
            ) : (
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
            )}
          </div>
        </div>

        {/* If Lecture Slot dropdown is active, put Search box cleanly in action strip */}
        {activeClassItem && activeClassItem.timetableSlots.length > 0 && (
          <div className="relative max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search student by Roll No or Name..."
              className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-xl text-xs font-semibold bg-slate-50"
            />
          </div>
        )}

        {/* Biometric Kiosk & View Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!allowedMethods.face || rows.length === 0}
              onClick={() => {
                if (!ensureFacultyAuthorizedForAction("OPEN_FACE")) return;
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
                if (!ensureFacultyAuthorizedForAction("OPEN_FINGERPRINT")) return;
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
              <span>Enroll Student Biometrics</span>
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
                  ? " Leave (L) / Absent (A) marking remains enabled."
                  : ""}
              </span>
            </div>
          )}

          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-black text-slate-700 uppercase tracking-wider">
              {subjectDisplay}
              {concernedFacDisplay ? ` • Faculty: ${concernedFacDisplay.name}` : ""} ({visibleRows.length} Students)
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
              Syncing admissions &amp; loading class roster...
            </div>
          ) : visibleRows.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <p className="text-sm font-bold text-slate-500">
                {classContextMeta?.requiresClassSelection
                  ? "Select one of your assigned classes above to load students."
                  : "No active students found matching this class / program / semester."}
              </p>
              <p className="text-xs text-slate-400">
                Click &ldquo;Sync Admissions&rdquo; above if new students were recently approved.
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
                        {row.markedBy && (
                          <div className="text-[10px] text-indigo-700 font-semibold mt-0.5">
                            By: {row.markedBy}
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
                {concernedFacDisplay ? ` • Concerned Faculty: ${concernedFacDisplay.name}` : ""}
              </div>
              <button
                type="button"
                onClick={handleSaveSheet}
                disabled={saving}
                className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-md disabled:opacity-50 cursor-pointer flex items-center gap-2"
              >
                {!classContextMeta?.canMarkAttendance && <Lock className="w-3.5 h-3.5" />}
                <span>
                  {saving
                    ? "Saving Register..."
                    : classContextMeta?.canMarkAttendance
                      ? "Save Class Attendance"
                      : "Verify Faculty & Save Attendance"}
                </span>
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
          reportTitle="OFFICIAL CLASS STUDENT ATTENDANCE REGISTER"
          scopeSubtitle={scopeLabel}
          dateLabel={
            viewTab === "ANALYTICS" ? `Period: ${analyticsFrom} to ${analyticsTo}` : `Date: ${date}`
          }
          concernedFacultyName={concernedFacDisplay?.name || null}
          concernedFacultyDesignation={concernedFacDisplay?.designation || null}
          markedByLabel={classContextMeta?.actingFacultyName || null}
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
            void loadRoster(false);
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

      {facultyAuthModalOpen && authTargetForModal && (
        <ConcernedFacultyAuthModal
          isOpen={facultyAuthModalOpen}
          onClose={() => {
            setFacultyAuthModalOpen(false);
            setPendingActionAfterAuth(null);
          }}
          faculty={authTargetForModal}
          classLabel={scopeLabel}
          scannerBridgeUrl={policy.scannerBridgeUrl}
          onAuthenticated={handleFacultyAuthenticated}
        />
      )}
    </div>
  );
}
