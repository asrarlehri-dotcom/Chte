import { MODULES, ACTIONS, ModuleKey, ActionKey } from "@/lib/permissions-constants";

export interface RoleDefinition {
  key: string;
  label: string;
  badge: string;
  category: "GOVERNANCE" | "EXECUTIVE" | "ACADEMIC" | "EXAMS" | "FINANCE" | "ESTABLISHMENT" | "CUSTOM";
  description: string;
  isSystemLocked?: boolean;
  isCentralOnly?: boolean;
  isCustom?: boolean;
}

export const BUILT_IN_ROLES: RoleDefinition[] = [
  {
    key: "COLLEGE_ADMIN",
    label: "College Admin",
    badge: "Campus Owner",
    category: "GOVERNANCE",
    description: "Full college authority: manages users, custom roles, permissions, academics, finance & settings.",
    isSystemLocked: true,
  },
  {
    key: "PRINCIPAL",
    label: "Principal",
    badge: "Head of Institute",
    category: "EXECUTIVE",
    description: "Executive view across all departments, approvals, locks, official printouts & audit oversight (non-destructive defaults).",
  },
  {
    key: "VICE_PRINCIPAL",
    label: "Vice Principal",
    badge: "Academic & Discipline",
    category: "EXECUTIVE",
    description: "Supervises admissions, students, attendance, timetable, faculty coordination, hostel & library.",
  },
  {
    key: "BS_CONTROLLER",
    label: "Controller of Examinations",
    badge: "Exams Apex",
    category: "EXAMS",
    description: "Manages exams, datesheets, duty rosters, marks, GPA/CGPA, DMC, transcripts, gazettes & graduations.",
  },
  {
    key: "BS_COORDINATOR",
    label: "BS Coordinator",
    badge: "BS Programs",
    category: "ACADEMIC",
    description: "Coordinates BS programs, courses, enrollments, admissions, timetable, attendance, promotions & library.",
  },
  {
    key: "ACCOUNTS_OFFICER",
    label: "Accounts Officer",
    badge: "Finance & Challans",
    category: "FINANCE",
    description: "Manages tuition fees, fee challans, expenses, hostel rent/mess bills, library fines & audit views.",
  },
  {
    key: "SUPERINTENDENT",
    label: "Superintendent",
    badge: "Exams & Admin Office",
    category: "EXAMS",
    description: "Handles exam hall supervision, datesheets, invigilation support, student admissions, attendance & campus registers.",
  },
  {
    key: "EB_BRANCH",
    label: "EB Branch (Establishment)",
    badge: "Staff & HR",
    category: "ESTABLISHMENT",
    description: "Manages faculty & staff registry, joining/relieving/leave dossiers, staff attendance & salary/establishment vouchers.",
  },
  {
    key: "ADMIN",
    label: "Campus Office Admin",
    badge: "Staff Admin",
    category: "GOVERNANCE",
    description: "Day-to-day admissions, student records, courses, attendance, fees, expenses, library & hostel operations.",
  },
  {
    key: "BS_FACULTY",
    label: "BS Teaching Faculty",
    badge: "Lecturer",
    category: "ACADEMIC",
    description: "Assigned BS class attendance, assigned course marks entry & library catalog browsing.",
  },
  {
    key: "INTER_FACULTY",
    label: "Intermediate Faculty",
    badge: "Inter Lecturer",
    category: "ACADEMIC",
    description: "Intermediate class attendance & library catalog browsing.",
  },
  {
    key: "FACULTY",
    label: "Teaching Faculty (General)",
    badge: "Faculty",
    category: "ACADEMIC",
    description: "General college faculty: assigned class student attendance, course marks & library browsing.",
  },
  {
    key: "CHTE_ADMIN",
    label: "HEMIS Directorate Admin",
    badge: "Central Apex",
    category: "GOVERNANCE",
    description: "Central provincial governance across all affiliated colleges.",
    isSystemLocked: true,
    isCentralOnly: true,
  },
];

export interface ModuleMetadata {
  key: ModuleKey;
  title: string;
  category: "BS" | "INTER" | "FACILITIES" | "ADMIN";
  description: string;
}

export const MODULE_METADATA_LIST: ModuleMetadata[] = [
  // BS Degree
  { key: MODULES.BS_ADMISSIONS, title: "BS Admissions", category: "BS", description: "Online/walk-in admission forms, verification & approval." },
  { key: MODULES.BS_ACADEMIC_SETUP, title: "Departments & Programs", category: "BS", description: "Manage college departments, BS/Inter programs & batches." },
  { key: MODULES.BS_STUDENTS, title: "BS Students Registry", category: "BS", description: "Registered students list, roll numbers & profile management." },
  { key: MODULES.BS_COURSES, title: "Courses & Syllabus", category: "BS", description: "Semester courses, credit hours, syllabus & faculty allocation." },
  { key: MODULES.BS_ENROLLMENTS, title: "Course Enrollments", category: "BS", description: "Enroll or update student course registrations." },
  { key: MODULES.BS_TIMETABLE, title: "Timetable & Datesheet", category: "BS", description: "Class schedules, combined lectures, exam datesheets & duties." },
  { key: MODULES.BS_ATTENDANCE, title: "Student & Staff Attendance", category: "BS", description: "Class-wise attendance (A/P/L, Face, Fingerprint) & staff registers." },
  { key: MODULES.BS_EXAMS, title: "Examinations & Exam Duty", category: "BS", description: "Exam scheduling, hall superintendence, invigilators & centers." },
  { key: MODULES.BS_MARKS, title: "Marks Entry & Assessments", category: "BS", description: "Sessional, midterm, practical & final marks entry/locking." },
  { key: MODULES.BS_RESULTS, title: "Semester Results", category: "BS", description: "Compile and publish semester examination results." },
  { key: MODULES.BS_GPA_CGPA, title: "GPA / CGPA Ledger", category: "BS", description: "Semester GPA and cumulative CGPA calculations." },
  { key: MODULES.BS_PROMOTIONS, title: "Semester Promotions", category: "BS", description: "Auto/batch promote cohorts to next semester." },
  { key: MODULES.BS_DMC, title: "Detailed Marks Certificate (DMC)", category: "BS", description: "Generate and print official DMCs." },
  { key: MODULES.BS_TRANSCRIPT, title: "Official Transcript", category: "BS", description: "Full 8-semester academic transcript printing." },
  { key: MODULES.BS_GAZETTE, title: "Result Gazette & Reports", category: "BS", description: "Official degree/semester result gazettes." },
  { key: MODULES.BS_STUDENT_ACTIONS, title: "Student Status Actions", category: "BS", description: "Freeze, quit, migration & reactivation actions." },
  { key: MODULES.BS_GRADUATION, title: "Graduation & Degree Clearance", category: "BS", description: "Final graduation clearance and degree lists." },
  { key: MODULES.BS_FEES, title: "BS Fees & Challan Ledger", category: "BS", description: "Fee structure, bank challan generation & payment posting." },
  // Intermediate
  { key: MODULES.INTER_ADMISSIONS, title: "Intermediate Admissions", category: "INTER", description: "F.Sc / F.A / ICS admissions & approvals." },
  { key: MODULES.INTER_STUDENTS, title: "Intermediate Students", category: "INTER", description: "Intermediate student rolls & sections." },
  { key: MODULES.INTER_FEES, title: "Intermediate Fees", category: "INTER", description: "Intermediate fee vouchers & collections." },
  { key: MODULES.INTER_ATTENDANCE, title: "Intermediate Attendance", category: "INTER", description: "Intermediate class attendance (A/P/L & biometrics)." },
  { key: MODULES.INTER_TIMETABLE, title: "Intermediate Timetable", category: "INTER", description: "Intermediate class & exam schedules." },
  { key: MODULES.INTER_FACULTY, title: "Intermediate Faculty Link", category: "INTER", description: "Intermediate teaching allocations." },
  { key: MODULES.INTER_REPORTS, title: "Intermediate Reports", category: "INTER", description: "Intermediate academic & administrative printouts." },
  // Campus Facilities & Establishment
  { key: MODULES.CAMPUS_FACULTY, title: "Faculty & Staff Establishment", category: "FACILITIES", description: "Faculty/staff profiles, joining/relieving, BPS & leave dossiers." },
  { key: MODULES.BS_LIBRARY, title: "Library Management System", category: "FACILITIES", description: "Books catalog, member cards, circulation, overdue fines & clearance." },
  { key: MODULES.BS_HOSTEL, title: "Hostel Management System", category: "FACILITIES", description: "Hostels, rooms, student allotments, monthly mess bills & visitors." },
  // Administration & Finance
  { key: MODULES.ADMIN_EXPENSES, title: "Expenses & Vouchers", category: "ADMIN", description: "College salaries, utilities, maintenance & expenditure ledger." },
  { key: MODULES.ADMIN_AUDIT_LOGS, title: "Security & Audit Logs", category: "ADMIN", description: "Track user activities, changes, approvals & deletions." },
  { key: MODULES.ADMIN_SETTINGS, title: "College Settings & Branding", category: "ADMIN", description: "Academic sessions, bank accounts, logos & theme setup." },
  { key: MODULES.ADMIN_USERS, title: "Users & Role Assignment", category: "ADMIN", description: "Create staff accounts, assign roles & deactivate users." },
  { key: MODULES.ADMIN_PERMISSIONS, title: "Role Permissions Matrix", category: "ADMIN", description: "Configure module/action permissions and manage custom roles." },
];

export const PRIMARY_ACTIONS: ActionKey[] = [
  ACTIONS.VIEW,
  ACTIONS.ADD,
  ACTIONS.EDIT,
  ACTIONS.DELETE,
  ACTIONS.APPROVE,
];

export const ADVANCED_ACTIONS: ActionKey[] = [
  ACTIONS.GENERATE,
  ACTIONS.PRINT,
  ACTIONS.EXPORT,
  ACTIONS.DOWNLOAD,
  ACTIONS.LOCK,
];

export const ALL_ACTION_KEYS: ActionKey[] = [...PRIMARY_ACTIONS, ...ADVANCED_ACTIONS];

const VIEW_ONLY: ActionKey[] = [ACTIONS.VIEW, ACTIONS.PRINT, ACTIONS.EXPORT, ACTIONS.DOWNLOAD];
const VIEW_ADD_EDIT: ActionKey[] = [
  ACTIONS.VIEW,
  ACTIONS.ADD,
  ACTIONS.EDIT,
  ACTIONS.PRINT,
  ACTIONS.EXPORT,
  ACTIONS.DOWNLOAD,
];
const VIEW_ADD_EDIT_APPROVE: ActionKey[] = [
  ...VIEW_ADD_EDIT,
  ACTIONS.APPROVE,
  ACTIONS.GENERATE,
];
const FULL_MODULE_ACTIONS: ActionKey[] = [...ALL_ACTION_KEYS];

function grantModules(
  map: Record<string, boolean>,
  mods: ModuleKey[],
  acts: ActionKey[]
) {
  for (const mod of mods) {
    for (const act of acts) {
      map[`${mod}.${act}`] = true;
    }
  }
}

/**
 * Computes institutional best-practice default permissions for every built-in role.
 * College Admin can customize or override every single cell via /admin/permissions.
 */
export function buildDefaultMatrixForRole(role: string): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  for (const mod of Object.values(MODULES)) {
    for (const act of ALL_ACTION_KEYS) {
      map[`${mod}.${act}`] = false;
    }
  }

  if (role === "SUPER_ADMIN" || role === "CHTE_ADMIN" || role === "COLLEGE_ADMIN") {
    grantModules(map, Object.values(MODULES), FULL_MODULE_ACTIONS);
    return map;
  }

  if (role === "PRINCIPAL") {
    // Principal: Executive oversight, approvals, locks, printing, campus operations —
    // NO destructive DELETE defaults on core records unless explicitly granted by College Admin.
    const execApproveMods: ModuleKey[] = [
      MODULES.BS_ADMISSIONS,
      MODULES.INTER_ADMISSIONS,
      MODULES.BS_EXAMS,
      MODULES.BS_RESULTS,
      MODULES.BS_PROMOTIONS,
      MODULES.BS_STUDENT_ACTIONS,
      MODULES.BS_GRADUATION,
      MODULES.CAMPUS_FACULTY,
      MODULES.BS_FEES,
      MODULES.INTER_FEES,
      MODULES.ADMIN_EXPENSES,
      MODULES.BS_LIBRARY,
      MODULES.BS_HOSTEL,
    ];
    grantModules(map, Object.values(MODULES), [
      ACTIONS.VIEW,
      ACTIONS.PRINT,
      ACTIONS.EXPORT,
      ACTIONS.DOWNLOAD,
    ]);
    grantModules(map, execApproveMods, [ACTIONS.APPROVE, ACTIONS.LOCK]);
    grantModules(map, [MODULES.BS_ATTENDANCE, MODULES.INTER_ATTENDANCE, MODULES.ADMIN_SETTINGS], [ACTIONS.ADD, ACTIONS.EDIT]);
    // Keep ADMIN.USERS & ADMIN.PERMISSIONS read-only or restricted to College Admin by default
    map[`${MODULES.ADMIN_USERS}.${ACTIONS.VIEW}`] = true;
    map[`${MODULES.ADMIN_PERMISSIONS}.${ACTIONS.VIEW}`] = true;
    return map;
  }

  if (role === "VICE_PRINCIPAL") {
    grantModules(
      map,
      [
        MODULES.BS_ADMISSIONS,
        MODULES.BS_STUDENTS,
        MODULES.BS_COURSES,
        MODULES.BS_ENROLLMENTS,
        MODULES.BS_ATTENDANCE,
        MODULES.BS_TIMETABLE,
        MODULES.BS_PROMOTIONS,
        MODULES.BS_STUDENT_ACTIONS,
        MODULES.INTER_ADMISSIONS,
        MODULES.INTER_STUDENTS,
        MODULES.INTER_ATTENDANCE,
        MODULES.INTER_TIMETABLE,
        MODULES.CAMPUS_FACULTY,
        MODULES.BS_LIBRARY,
        MODULES.BS_HOSTEL,
      ],
      VIEW_ADD_EDIT_APPROVE
    );
    grantModules(
      map,
      [
        MODULES.BS_EXAMS,
        MODULES.BS_MARKS,
        MODULES.BS_RESULTS,
        MODULES.BS_GAZETTE,
        MODULES.BS_FEES,
        MODULES.INTER_FEES,
        MODULES.ADMIN_EXPENSES,
        MODULES.ADMIN_AUDIT_LOGS,
      ],
      VIEW_ONLY
    );
    return map;
  }

  if (role === "BS_CONTROLLER") {
    grantModules(
      map,
      [
        MODULES.BS_EXAMS,
        MODULES.BS_MARKS,
        MODULES.BS_RESULTS,
        MODULES.BS_GPA_CGPA,
        MODULES.BS_DMC,
        MODULES.BS_TRANSCRIPT,
        MODULES.BS_GAZETTE,
        MODULES.BS_GRADUATION,
        MODULES.BS_PROMOTIONS,
        MODULES.BS_TIMETABLE,
      ],
      FULL_MODULE_ACTIONS
    );
    grantModules(map, [MODULES.BS_COURSES, MODULES.BS_ENROLLMENTS], VIEW_ADD_EDIT);
    grantModules(
      map,
      [
        MODULES.BS_ADMISSIONS,
        MODULES.BS_STUDENTS,
        MODULES.BS_ACADEMIC_SETUP,
        MODULES.BS_ATTENDANCE,
        MODULES.BS_STUDENT_ACTIONS,
        MODULES.CAMPUS_FACULTY,
      ],
      VIEW_ONLY
    );
    return map;
  }

  if (role === "BS_COORDINATOR") {
    grantModules(
      map,
      [
        MODULES.BS_ACADEMIC_SETUP,
        MODULES.BS_ADMISSIONS,
        MODULES.BS_STUDENTS,
        MODULES.BS_COURSES,
        MODULES.BS_ENROLLMENTS,
        MODULES.BS_TIMETABLE,
        MODULES.BS_ATTENDANCE,
        MODULES.BS_PROMOTIONS,
        MODULES.BS_STUDENT_ACTIONS,
        MODULES.BS_LIBRARY,
      ],
      [...VIEW_ADD_EDIT, ACTIONS.GENERATE, ACTIONS.APPROVE]
    );
    grantModules(
      map,
      [
        MODULES.BS_EXAMS,
        MODULES.BS_MARKS,
        MODULES.BS_RESULTS,
        MODULES.BS_GPA_CGPA,
        MODULES.BS_GAZETTE,
        MODULES.CAMPUS_FACULTY,
        MODULES.BS_HOSTEL,
      ],
      VIEW_ONLY
    );
    return map;
  }

  if (role === "ACCOUNTS_OFFICER") {
    grantModules(
      map,
      [MODULES.BS_FEES, MODULES.INTER_FEES, MODULES.ADMIN_EXPENSES],
      [...VIEW_ADD_EDIT_APPROVE]
    );
    grantModules(map, [MODULES.BS_HOSTEL, MODULES.BS_LIBRARY], VIEW_ADD_EDIT);
    grantModules(
      map,
      [
        MODULES.BS_ADMISSIONS,
        MODULES.BS_STUDENTS,
        MODULES.INTER_ADMISSIONS,
        MODULES.INTER_STUDENTS,
        MODULES.CAMPUS_FACULTY,
        MODULES.ADMIN_AUDIT_LOGS,
      ],
      VIEW_ONLY
    );
    return map;
  }

  if (role === "SUPERINTENDENT") {
    grantModules(
      map,
      [
        MODULES.BS_EXAMS,
        MODULES.BS_TIMETABLE,
        MODULES.BS_ATTENDANCE,
        MODULES.BS_ADMISSIONS,
        MODULES.BS_STUDENTS,
        MODULES.INTER_ADMISSIONS,
        MODULES.INTER_STUDENTS,
        MODULES.INTER_ATTENDANCE,
        MODULES.INTER_TIMETABLE,
        MODULES.BS_HOSTEL,
        MODULES.BS_LIBRARY,
      ],
      [...VIEW_ADD_EDIT, ACTIONS.GENERATE]
    );
    grantModules(
      map,
      [MODULES.BS_RESULTS, MODULES.BS_GAZETTE, MODULES.CAMPUS_FACULTY, MODULES.ADMIN_EXPENSES],
      VIEW_ONLY
    );
    return map;
  }

  if (role === "EB_BRANCH") {
    grantModules(
      map,
      [
        MODULES.CAMPUS_FACULTY,
        MODULES.INTER_FACULTY,
        MODULES.BS_ATTENDANCE,
        MODULES.INTER_ATTENDANCE,
        MODULES.ADMIN_EXPENSES,
      ],
      [...VIEW_ADD_EDIT, ACTIONS.APPROVE]
    );
    grantModules(
      map,
      [
        MODULES.BS_STUDENTS,
        MODULES.BS_HOSTEL,
        MODULES.BS_LIBRARY,
        MODULES.ADMIN_SETTINGS,
        MODULES.ADMIN_AUDIT_LOGS,
      ],
      VIEW_ONLY
    );
    return map;
  }

  if (role === "ADMIN") {
    grantModules(
      map,
      [
        MODULES.BS_ADMISSIONS,
        MODULES.BS_ACADEMIC_SETUP,
        MODULES.BS_STUDENTS,
        MODULES.BS_COURSES,
        MODULES.BS_ENROLLMENTS,
        MODULES.BS_ATTENDANCE,
        MODULES.BS_TIMETABLE,
        MODULES.BS_FEES,
        MODULES.BS_LIBRARY,
        MODULES.BS_HOSTEL,
        MODULES.CAMPUS_FACULTY,
        MODULES.INTER_ADMISSIONS,
        MODULES.INTER_STUDENTS,
        MODULES.INTER_ATTENDANCE,
        MODULES.INTER_FEES,
        MODULES.ADMIN_EXPENSES,
      ],
      [...VIEW_ADD_EDIT_APPROVE]
    );
    grantModules(map, [MODULES.ADMIN_SETTINGS, MODULES.ADMIN_AUDIT_LOGS], VIEW_ONLY);
    return map;
  }

  if (role === "BS_FACULTY") {
    grantModules(map, [MODULES.BS_ATTENDANCE, MODULES.BS_MARKS], VIEW_ADD_EDIT);
    map[`${MODULES.BS_LIBRARY}.${ACTIONS.VIEW}`] = true;
    return map;
  }

  if (role === "INTER_FACULTY") {
    grantModules(map, [MODULES.INTER_ATTENDANCE, MODULES.BS_ATTENDANCE], VIEW_ADD_EDIT);
    map[`${MODULES.BS_LIBRARY}.${ACTIONS.VIEW}`] = true;
    return map;
  }

  if (role === "FACULTY" || role === "TEACHER") {
    grantModules(
      map,
      [MODULES.BS_ATTENDANCE, MODULES.INTER_ATTENDANCE, MODULES.BS_MARKS],
      VIEW_ADD_EDIT
    );
    map[`${MODULES.BS_LIBRARY}.${ACTIONS.VIEW}`] = true;
    return map;
  }

  return map;
}

