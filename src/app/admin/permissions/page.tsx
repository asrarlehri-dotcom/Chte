"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import Link from "next/link";
import { usePermissions } from "@/lib/usePermissions";
import {
  MODULE_METADATA_LIST,
  PRIMARY_ACTIONS,
  ALL_ACTION_KEYS,
  RoleDefinition,
} from "@/lib/role-matrix";
import {
  ShieldCheck,
  Lock,
  Unlock,
  RotateCcw,
  Save,
  Plus,
  Trash2,
  Edit3,
  Users,
  Search,
  CheckSquare,
  Printer,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Building2,
  X,
} from "lucide-react";

interface CollegeSummary {
  id: string;
  name: string;
  code: string;
}

interface PermissionsApiResponse {
  isCentral: boolean;
  targetCollegeId: string | null;
  collegeInfo: CollegeSummary | null;
  rolesCatalog: RoleDefinition[];
  customRoles: RoleDefinition[];
  effectiveMatrixByRole: Record<string, Record<string, boolean>>;
  collegeOverrides: Record<string, Record<string, boolean>>;
}

const ACTION_LABELS: Record<string, { short: string; full: string }> = {
  VIEW: { short: "View", full: "View / Read" },
  ADD: { short: "Add", full: "Create / Add" },
  EDIT: { short: "Edit", full: "Update / Edit" },
  DELETE: { short: "Delete", full: "Delete / Deactivate" },
  APPROVE: { short: "Approve", full: "Approve / Verify" },
  GENERATE: { short: "Generate", full: "Auto-Generate" },
  PRINT: { short: "Print", full: "Print Official Copy" },
  EXPORT: { short: "Export", full: "CSV / PDF Export" },
  DOWNLOAD: { short: "Download", full: "Download Files" },
  LOCK: { short: "Lock", full: "Finalize / Lock" },
};

const CATEGORY_TABS: Array<{ key: string; label: string }> = [
  { key: "ALL", label: "All Modules" },
  { key: "BS", label: "BS Degree ERP" },
  { key: "INTER", label: "Intermediate" },
  { key: "FACILITIES", label: "Faculty, Library & Hostel" },
  { key: "ADMIN", label: "Finance, Settings & Governance" },
];

const ROLE_CATEGORY_STYLE: Record<string, string> = {
  GOVERNANCE: "bg-indigo-100 text-indigo-800 border-indigo-200",
  EXECUTIVE: "bg-amber-100 text-amber-800 border-amber-200",
  EXAMS: "bg-rose-100 text-rose-800 border-rose-200",
  ACADEMIC: "bg-blue-100 text-blue-800 border-blue-200",
  FINANCE: "bg-emerald-100 text-emerald-800 border-emerald-200",
  ESTABLISHMENT: "bg-cyan-100 text-cyan-800 border-cyan-200",
  CUSTOM: "bg-purple-100 text-purple-800 border-purple-200",
};

export default function RolePermissionsPage() {
  const { refresh: refreshCurrentPermissions } = usePermissions();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const [isCentral, setIsCentral] = useState(false);
  const [selectedCollegeId, setSelectedCollegeId] = useState<string>("");
  const [collegesList, setCollegesList] = useState<CollegeSummary[]>([]);
  const [collegeInfo, setCollegeInfo] = useState<CollegeSummary | null>(null);

  const [rolesCatalog, setRolesCatalog] = useState<RoleDefinition[]>([]);
  const [matrixByRole, setMatrixByRole] = useState<Record<string, Record<string, boolean>>>({});
  const [savedMatrixByRole, setSavedMatrixByRole] = useState<Record<string, Record<string, boolean>>>({});

  const [selectedRoleKey, setSelectedRoleKey] = useState<string>("PRINCIPAL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [moduleSearch, setModuleSearch] = useState<string>("");
  const [roleSearch, setRoleSearch] = useState<string>("");
  const [showAdvancedActions, setShowAdvancedActions] = useState<boolean>(false);

  // Create/Edit Custom Role Modal state
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [editingCustomRole, setEditingCustomRole] = useState<RoleDefinition | null>(null);
  const [customLabel, setCustomLabel] = useState("");
  const [customKeyInput, setCustomKeyInput] = useState("");
  const [customBadge, setCustomBadge] = useState("Custom Staff");
  const [customDescription, setCustomDescription] = useState("");
  const [cloneFromRole, setCloneFromRole] = useState("PRINCIPAL");
  const [customSaving, setCustomSaving] = useState(false);

  const fetchMatrixData = useCallback(
    async (collegeIdParam?: string) => {
      try {
        const query = collegeIdParam ? `?collegeId=${encodeURIComponent(collegeIdParam)}` : "";
        const res = await fetch(`/api/admin/permissions${query}`);
        if (!res.ok) {
          const err = await res.json().catch(() => ({ error: "Access denied" }));
          setErrorMsg(err.error || "Unable to load permissions matrix.");
          setLoading(false);
          return;
        }
        const data = (await res.json()) as PermissionsApiResponse;
        setIsCentral(Boolean(data.isCentral));
        setCollegeInfo(data.collegeInfo || null);
        setRolesCatalog(data.rolesCatalog || []);
        setMatrixByRole(data.effectiveMatrixByRole || {});
        setSavedMatrixByRole(JSON.parse(JSON.stringify(data.effectiveMatrixByRole || {})));
        setErrorMsg("");

        setSelectedRoleKey((prev) => {
          const exists = (data.rolesCatalog || []).some((r) => r.key === prev);
          if (exists) return prev;
          const principal = (data.rolesCatalog || []).find((r) => r.key === "PRINCIPAL");
          return principal?.key || data.rolesCatalog?.[0]?.key || "PRINCIPAL";
        });

        if (data.isCentral) {
          fetch("/api/chte/colleges")
            .then((r) => (r.ok ? r.json() : []))
            .then((list) => {
              if (Array.isArray(list)) {
                setCollegesList(
                  list.map((c: { id: string; name: string; code: string }) => ({
                    id: c.id,
                    name: c.name,
                    code: c.code,
                  }))
                );
              }
            })
            .catch(() => {});
        }
      } catch {
        setErrorMsg("Failed to fetch permission matrix from server.");
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await fetchMatrixData(selectedCollegeId || undefined);
    };
    run();
    return () => {
      active = false;
    };
  }, [fetchMatrixData, selectedCollegeId]);

  const selectedRole = useMemo(
    () => rolesCatalog.find((r) => r.key === selectedRoleKey) || null,
    [rolesCatalog, selectedRoleKey]
  );

  const activeMatrix = useMemo(
    () => matrixByRole[selectedRoleKey] || {},
    [matrixByRole, selectedRoleKey]
  );

  const visibleActions = useMemo(
    () => (showAdvancedActions ? ALL_ACTION_KEYS : PRIMARY_ACTIONS),
    [showAdvancedActions]
  );

  const filteredRoles = useMemo(() => {
    const q = roleSearch.trim().toLowerCase();
    if (!q) return rolesCatalog;
    return rolesCatalog.filter(
      (r) =>
        r.label.toLowerCase().includes(q) ||
        r.key.toLowerCase().includes(q) ||
        r.badge.toLowerCase().includes(q)
    );
  }, [rolesCatalog, roleSearch]);

  const filteredModules = useMemo(() => {
    const q = moduleSearch.trim().toLowerCase();
    return MODULE_METADATA_LIST.filter((m) => {
      if (categoryFilter !== "ALL" && m.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.key.toLowerCase().includes(q)
      );
    });
  }, [categoryFilter, moduleSearch]);

  const dirtyCount = useMemo(() => {
    const curr = matrixByRole[selectedRoleKey] || {};
    const orig = savedMatrixByRole[selectedRoleKey] || {};
    let count = 0;
    for (const mod of MODULE_METADATA_LIST) {
      for (const act of ALL_ACTION_KEYS) {
        const k = `${mod.key}.${act}`;
        if (Boolean(curr[k]) !== Boolean(orig[k])) {
          count += 1;
        }
      }
    }
    return count;
  }, [matrixByRole, savedMatrixByRole, selectedRoleKey]);

  const countGrantedModulesForRole = (roleKey: string): number => {
    const m = matrixByRole[roleKey] || {};
    let activeMods = 0;
    for (const mod of MODULE_METADATA_LIST) {
      if (ALL_ACTION_KEYS.some((act) => m[`${mod.key}.${act}`] === true)) {
        activeMods += 1;
      }
    }
    return activeMods;
  };

  const toggleCell = (moduleKey: string, actionKey: string) => {
    if (!selectedRole || selectedRole.isSystemLocked) return;
    const cellKey = `${moduleKey}.${actionKey}`;
    setMatrixByRole((prev) => {
      const roleMap = { ...(prev[selectedRoleKey] || {}) };
      roleMap[cellKey] = !roleMap[cellKey];
      return { ...prev, [selectedRoleKey]: roleMap };
    });
    setSuccessMsg("");
  };

  const toggleModuleRow = (moduleKey: string) => {
    if (!selectedRole || selectedRole.isSystemLocked) return;
    setMatrixByRole((prev) => {
      const roleMap = { ...(prev[selectedRoleKey] || {}) };
      const allOn = visibleActions.every((act) => roleMap[`${moduleKey}.${act}`] === true);
      for (const act of visibleActions) {
        roleMap[`${moduleKey}.${act}`] = !allOn;
      }
      return { ...prev, [selectedRoleKey]: roleMap };
    });
    setSuccessMsg("");
  };

  const toggleActionColumn = (actionKey: string) => {
    if (!selectedRole || selectedRole.isSystemLocked) return;
    setMatrixByRole((prev) => {
      const roleMap = { ...(prev[selectedRoleKey] || {}) };
      const allOn = filteredModules.every(
        (mod) => roleMap[`${mod.key}.${actionKey}`] === true
      );
      for (const mod of filteredModules) {
        roleMap[`${mod.key}.${actionKey}`] = !allOn;
      }
      return { ...prev, [selectedRoleKey]: roleMap };
    });
    setSuccessMsg("");
  };

  const handleSaveMatrix = async () => {
    if (!selectedRole || selectedRole.isSystemLocked) return;
    setSaving(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await fetch("/api/admin/permissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: selectedRoleKey,
          collegeId: selectedCollegeId || undefined,
          mode: "SAVE",
          updates: matrixByRole[selectedRoleKey] || {},
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to save permissions");
      } else {
        setMatrixByRole((prev) => ({ ...prev, [selectedRoleKey]: data.matrix }));
        setSavedMatrixByRole((prev) => ({ ...prev, [selectedRoleKey]: { ...data.matrix } }));
        setSuccessMsg(`Saved permission matrix for "${selectedRole.label}".`);
        refreshCurrentPermissions();
      }
    } catch {
      setErrorMsg("Network error while saving permission matrix.");
    } finally {
      setSaving(false);
    }
  };

  const handleModeAction = async (mode: "RESET_PRESET" | "GRANT_ALL" | "REVOKE_ALL") => {
    if (!selectedRole || selectedRole.isSystemLocked) return;
    const labelMap = {
      RESET_PRESET: `reset "${selectedRole.label}" to recommended institutional defaults`,
      GRANT_ALL: `grant ALL module permissions to "${selectedRole.label}"`,
      REVOKE_ALL: `revoke ALL permissions from "${selectedRole.label}"`,
    };
    if (!confirm(`Are you sure you want to ${labelMap[mode]}?`)) return;

    setSaving(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await fetch("/api/admin/permissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: selectedRoleKey,
          collegeId: selectedCollegeId || undefined,
          mode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Operation failed");
      } else {
        setMatrixByRole((prev) => ({ ...prev, [selectedRoleKey]: data.matrix }));
        setSavedMatrixByRole((prev) => ({ ...prev, [selectedRoleKey]: { ...data.matrix } }));
        setSuccessMsg(`Updated permissions for "${selectedRole.label}".`);
        refreshCurrentPermissions();
      }
    } catch {
      setErrorMsg("Network error while updating role permissions.");
    } finally {
      setSaving(false);
    }
  };

  const openCreateModal = () => {
    setEditingCustomRole(null);
    setCustomLabel("");
    setCustomKeyInput("");
    setCustomBadge("Custom Role");
    setCustomDescription("");
    setCloneFromRole("SUPERINTENDENT");
    setCustomModalOpen(true);
  };

  const openEditModal = (r: RoleDefinition) => {
    setEditingCustomRole(r);
    setCustomLabel(r.label);
    setCustomKeyInput(r.key);
    setCustomBadge(r.badge);
    setCustomDescription(r.description);
    setCloneFromRole("");
    setCustomModalOpen(true);
  };

  const derivedKeyPreview = (customKeyInput || customLabel)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  const handleSaveCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomSaving(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await fetch("/api/admin/permissions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: editingCustomRole ? editingCustomRole.key : derivedKeyPreview,
          label: customLabel.trim(),
          badge: customBadge.trim() || "Custom Role",
          description: customDescription.trim(),
          cloneFromRole: editingCustomRole ? undefined : cloneFromRole || undefined,
          isEdit: Boolean(editingCustomRole),
          collegeId: selectedCollegeId || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to save custom role");
      } else {
        setCustomModalOpen(false);
        await fetchMatrixData(selectedCollegeId || undefined);
        if (data.role?.key) {
          setSelectedRoleKey(data.role.key);
        }
        setSuccessMsg(
          editingCustomRole
            ? `Updated custom role "${customLabel}".`
            : `Created custom role "${customLabel}" — configure its checkboxes below and save!`
        );
      }
    } catch {
      setErrorMsg("Failed to save custom role.");
    } finally {
      setCustomSaving(false);
    }
  };

  const handleDeleteCustomRole = async (roleDef: RoleDefinition) => {
    if (
      !confirm(
        `Delete custom role "${roleDef.label}" (${roleDef.key})? This cannot be undone.`
      )
    ) {
      return;
    }
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const query = new URLSearchParams({ roleKey: roleDef.key });
      if (selectedCollegeId) query.set("collegeId", selectedCollegeId);
      const res = await fetch(`/api/admin/permissions?${query.toString()}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not delete custom role.");
      } else {
        setSuccessMsg(`Deleted custom role "${roleDef.label}".`);
        if (selectedRoleKey === roleDef.key) {
          setSelectedRoleKey("PRINCIPAL");
        }
        await fetchMatrixData(selectedCollegeId || undefined);
      }
    } catch {
      setErrorMsg("Network error while deleting custom role.");
    }
  };

  if (loading) {
    return (
      <div className="p-8 max-w-7xl mx-auto">
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center shadow-sm">
          <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm font-bold text-slate-600">
            Loading Institutional Role Permissions Matrix...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-[1440px] mx-auto space-y-5">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#090E24] via-slate-900 to-indigo-950 rounded-3xl p-6 text-white shadow-xl border border-white/10">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                <ShieldCheck className="w-3.5 h-3.5" />
                College Governance Control
              </span>
              {collegeInfo ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-white/10 text-slate-200 border border-white/15">
                  <Building2 className="w-3 h-3 text-indigo-300" />
                  {collegeInfo.name} ({collegeInfo.code})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-indigo-500/20 text-indigo-200 border border-indigo-400/30">
                  Global HEMIS Baseline Matrix
                </span>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              Role Permissions Matrix & Custom Roles
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-3xl">
              Full College Admin authority: configure View, Add, Edit, Delete, Approve, Print & Lock access for Principal, Vice Principal, Controller, BS Coordinator, Accounts Officer, Superintendent, EB Branch, Faculty, or create custom roles.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 print:hidden">
            {isCentral && collegesList.length > 0 && (
              <select
                value={selectedCollegeId}
                onChange={(e) => setSelectedCollegeId(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-800/90 border border-white/20 text-xs font-bold text-white outline-none focus:ring-2 focus:ring-emerald-400"
              >
                <option value="">Global HEMIS Baseline</option>
                {collegesList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            )}
            <button
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 text-xs font-black shadow-lg shadow-emerald-500/25 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Create Custom Role
            </button>
            <Link
              href="/admin/users"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/20 transition-all"
            >
              <Users className="w-4 h-4" />
              Users & Role Assignment
            </Link>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/15 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Print
            </button>
          </div>
        </div>
      </div>

      {/* Feedback Alerts */}
      {errorMsg && (
        <div className="flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
          <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Sidebar: Roles Catalog */}
        <div className="xl:col-span-4 2xl:col-span-3 bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden print:hidden">
          <div className="p-4 border-b border-slate-100 bg-slate-50/70 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black text-slate-800 uppercase tracking-wider">
                Institutional Roles ({rolesCatalog.length})
              </h2>
              <button
                onClick={openCreateModal}
                className="text-[11px] font-black text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Custom
              </button>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={roleSearch}
                onChange={(e) => setRoleSearch(e.target.value)}
                placeholder="Filter roles (Principal, EB Branch...)"
                className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto p-2 space-y-1">
            {filteredRoles.map((r) => {
              const isSelected = r.key === selectedRoleKey;
              const activeMods = countGrantedModulesForRole(r.key);
              const catClass =
                ROLE_CATEGORY_STYLE[r.category] ||
                "bg-slate-100 text-slate-700 border-slate-200";

              return (
                <div
                  key={r.key}
                  onClick={() => {
                    setSelectedRoleKey(r.key);
                    setSuccessMsg("");
                    setErrorMsg("");
                  }}
                  className={`p-3 rounded-2xl border transition-all cursor-pointer ${
                    isSelected
                      ? "bg-indigo-50/90 border-indigo-400 shadow-xs"
                      : "bg-white border-transparent hover:bg-slate-50 hover:border-slate-200"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`text-xs font-extrabold ${
                            isSelected ? "text-indigo-950" : "text-slate-800"
                          }`}
                        >
                          {r.label}
                        </span>
                        {r.isSystemLocked && (
                          <Lock className="w-3 h-3 text-amber-600 flex-shrink-0" />
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                        <span
                          className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded border ${catClass}`}
                        >
                          {r.badge}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                          {r.key}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 flex-shrink-0">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                        {activeMods}/{MODULE_METADATA_LIST.length}
                      </span>
                      {r.isCustom && (
                        <div
                          className="flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => openEditModal(r)}
                            title="Edit Custom Role"
                            className="p-1 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-100 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomRole(r)}
                            title="Delete Custom Role"
                            className="p-1 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-100 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1.5 line-clamp-2">
                    {r.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Panel: Selected Role Permission Matrix */}
        <div className="xl:col-span-8 2xl:col-span-9 space-y-4">
          {selectedRole && (
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 space-y-4">
              {/* Role Info + Governance Controls */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-xl font-black text-slate-900">
                      {selectedRole.label}
                    </h2>
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 border border-slate-200">
                      {selectedRole.key}
                    </span>
                    {selectedRole.isCustom && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200">
                        <Sparkles className="w-3 h-3" /> Custom Role
                      </span>
                    )}
                    {selectedRole.isSystemLocked ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-black px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                        <Lock className="w-3 h-3" /> Full Access Always Enabled
                      </span>
                    ) : dirtyCount > 0 ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-black px-2.5 py-0.5 rounded-full bg-orange-100 text-orange-800 border border-orange-200 animate-pulse">
                        {dirtyCount} unsaved change(s)
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-slate-600">{selectedRole.description}</p>
                </div>

                {!selectedRole.isSystemLocked && (
                  <div className="flex flex-wrap items-center gap-2 print:hidden">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleModeAction("RESET_PRESET")}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset Default
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleModeAction("GRANT_ALL")}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      Grant All
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleModeAction("REVOKE_ALL")}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      Revoke All
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSaveMatrix}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-md shadow-indigo-500/25 cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {saving ? "Saving..." : "Save Permissions"}
                    </button>
                  </div>
                )}
              </div>

              {/* Filters & Column Mode Toolbar */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 print:hidden">
                <div className="flex flex-wrap items-center gap-1.5">
                  {CATEGORY_TABS.map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setCategoryFilter(tab.key)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        categoryFilter === tab.key
                          ? "bg-slate-900 text-white shadow-xs"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={moduleSearch}
                      onChange={(e) => setModuleSearch(e.target.value)}
                      placeholder="Search module..."
                      className="pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAdvancedActions((v) => !v)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      showAdvancedActions
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {showAdvancedActions ? "Showing All 10 Actions" : "+ Show Print / Export / Lock"}
                  </button>
                </div>
              </div>

              {/* Matrix Table */}
              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white text-[11px] font-black uppercase tracking-wider">
                      <th className="py-3 px-4 min-w-[240px]">
                        Module & Functional Scope ({filteredModules.length})
                      </th>
                      {visibleActions.map((act) => (
                        <th key={act} className="py-3 px-2 text-center min-w-[74px]">
                          <button
                            type="button"
                            disabled={selectedRole.isSystemLocked}
                            onClick={() => toggleActionColumn(act)}
                            title={
                              selectedRole.isSystemLocked
                                ? "System locked"
                                : `Click to toggle ${ACTION_LABELS[act]?.full || act} for visible modules`
                            }
                            className="inline-flex flex-col items-center gap-0.5 hover:text-emerald-300 transition-colors cursor-pointer disabled:cursor-default"
                          >
                            <span>{ACTION_LABELS[act]?.short || act}</span>
                          </button>
                        </th>
                      ))}
                      {!selectedRole.isSystemLocked && (
                        <th className="py-3 px-3 text-center print:hidden">Row</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredModules.map((mod) => {
                      const allRowGranted = visibleActions.every(
                        (act) => activeMatrix[`${mod.key}.${act}`] === true
                      );
                      return (
                        <tr
                          key={mod.key}
                          className="hover:bg-slate-50/80 transition-colors"
                        >
                          <td className="py-2.5 px-4">
                            <div className="font-bold text-slate-900">{mod.title}</div>
                            <div className="text-[11px] text-slate-500">
                              {mod.description}
                            </div>
                          </td>
                          {visibleActions.map((act) => {
                            const checked = activeMatrix[`${mod.key}.${act}`] === true;
                            const isDelete = act === "DELETE";
                            return (
                              <td key={act} className="py-2.5 px-2 text-center">
                                <label className="inline-flex items-center justify-center cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={selectedRole.isSystemLocked}
                                    onChange={() => toggleCell(mod.key, act)}
                                    className={`w-4 h-4 rounded border-slate-300 cursor-pointer disabled:cursor-not-allowed ${
                                      isDelete
                                        ? "accent-rose-600"
                                        : "accent-emerald-600"
                                    }`}
                                  />
                                </label>
                              </td>
                            );
                          })}
                          {!selectedRole.isSystemLocked && (
                            <td className="py-2.5 px-3 text-center print:hidden">
                              <button
                                type="button"
                                onClick={() => toggleModuleRow(mod.key)}
                                title="Toggle all visible permissions on this row"
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                                  allRowGranted
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                                    : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                                }`}
                              >
                                <CheckSquare className="w-3 h-3" />
                                {allRowGranted ? "None" : "All"}
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                    {filteredModules.length === 0 && (
                      <tr>
                        <td
                          colSpan={visibleActions.length + 2}
                          className="py-8 text-center text-slate-400 text-xs font-bold"
                        >
                          No modules match the current filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Custom Role Modal */}
      {customModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-emerald-400" />
                <h3 className="text-base font-black">
                  {editingCustomRole ? "Edit Custom Role" : "Create New Custom Role"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCustomModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomRole} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Role Display Title *
                </label>
                <input
                  type="text"
                  required
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                  placeholder="e.g. Chief Librarian, Hostel Warden, Admission Clerk"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {!editingCustomRole && (
                <div>
                  <label className="block text-xs font-extrabold text-slate-700 mb-1">
                    System Role Key (Auto-formatted Uppercase)
                  </label>
                  <input
                    type="text"
                    value={customKeyInput}
                    onChange={(e) => setCustomKeyInput(e.target.value)}
                    placeholder={derivedKeyPreview || "AUTO_GENERATED_KEY"}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-mono uppercase bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Stored role identifier:{" "}
                    <code className="font-bold text-indigo-700">
                      {derivedKeyPreview || "—"}
                    </code>
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-extrabold text-slate-700 mb-1">
                    Role Badge Label
                  </label>
                  <input
                    type="text"
                    value={customBadge}
                    onChange={(e) => setCustomBadge(e.target.value)}
                    placeholder="e.g. Hostel Wing"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                {!editingCustomRole && (
                  <div>
                    <label className="block text-xs font-extrabold text-slate-700 mb-1">
                      Clone Initial Permissions From
                    </label>
                    <select
                      value={cloneFromRole}
                      onChange={(e) => setCloneFromRole(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="">Start Blank (No Access)</option>
                      {rolesCatalog
                        .filter((r) => !r.isSystemLocked)
                        .map((r) => (
                          <option key={r.key} value={r.key}>
                            {r.label}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Description / Responsibilities
                </label>
                <textarea
                  rows={2}
                  value={customDescription}
                  onChange={(e) => setCustomDescription(e.target.value)}
                  placeholder="Describe what sections or operations this role handles..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCustomModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={customSaving}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-md shadow-indigo-500/20 cursor-pointer disabled:opacity-50"
                >
                  {customSaving
                    ? "Saving..."
                    : editingCustomRole
                    ? "Save Role Details"
                    : "Create Custom Role"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
