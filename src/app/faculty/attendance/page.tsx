"use client";

import { useState } from "react";
import { ClipboardCheck, UserCheck } from "lucide-react";
import StudentAttendancePortal from "@/components/attendance/StudentAttendancePortal";
import StaffAttendancePortal from "@/components/attendance/StaffAttendancePortal";

export default function UnifiedFacultyAttendanceHubPage() {
  const [section, setSection] = useState<"STUDENTS" | "STAFF">("STUDENTS");

  return (
    <div className="space-y-4">
      <div className="bg-white p-1.5 rounded-2xl border border-slate-200 shadow-2xs inline-flex gap-1.5 print:hidden">
        <button
          type="button"
          onClick={() => setSection("STUDENTS")}
          className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all cursor-pointer ${
            section === "STUDENTS"
              ? "bg-slate-900 text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <ClipboardCheck className="w-4 h-4" />
          <span>1. Attendance Students</span>
        </button>
        <button
          type="button"
          onClick={() => setSection("STAFF")}
          className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all cursor-pointer ${
            section === "STAFF"
              ? "bg-slate-900 text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <UserCheck className="w-4 h-4" />
          <span>2. Attendance Staff</span>
        </button>
      </div>

      {section === "STUDENTS" ? <StudentAttendancePortal /> : <StaffAttendancePortal />}
    </div>
  );
}
