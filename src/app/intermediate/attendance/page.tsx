"use client";

import StudentAttendancePortal from "@/components/attendance/StudentAttendancePortal";

export default function IntermediateAttendancePage() {
  return (
    <StudentAttendancePortal
      defaultEducationLevel="INTERMEDIATE"
      title="Intermediate Student Attendance"
      subtitle="Auto-synced with Approved Admissions — A / P / L Register, Fingerprint Scanner, and Live Face Recognition."
    />
  );
}
