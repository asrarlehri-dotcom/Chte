"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import Link from "next/link";
import { RoleDefinition, BUILT_IN_ROLES } from "@/lib/role-matrix";
import {
  Users,
  UserPlus,
  ShieldCheck,
  Search,
  Edit3,
  Power,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  X,
  Building2,
} from "lucide-react";

interface UserRecord {
  id: string;
  email: string;
  name: string;
  role: string;
  isActive: boolean;
  collegeId: string | null;
  createdAt: string;
  college?: {
    id: string;
    name: string;
    code: string;
  } | null;
}

interface CollegeItem {
  id: string;
  name: string;
  code: string;
}

const ROLE_BADGE_COLORS: Record<string, string> = {
  COLLEGE_ADMIN: "bg-indigo-100 text-indigo-800 border-indigo-200",
  CHTE_ADMIN: "bg-slate-900 text-emerald-300 border-slate-700",
  SUPER_ADMIN: "bg-slate-900 text-emerald-300 border-slate-700",
  PRINCIPAL: "bg-amber-100 text-amber-800 border-amber-200",
  VICE_PRINCIPAL: "bg-orange-100 text-orange-800 border-orange-200",
  BS_CONTROLLER: "bg-rose-100 text-rose-800 border-rose-200",
  BS_COORDINATOR: "bg-blue-100 text-blue-800 border-blue-200",
  ACCOUNTS_OFFICER: "bg-emerald-100 text-emerald-800 border-emerald-200",
  SUPERINTENDENT: "bg-violet-100 text-violet-800 border-violet-200",
  EB_BRANCH: "bg-cyan-100 text-cyan-800 border-cyan-200",
  ADMIN: "bg-teal-100 text-teal-800 border-teal-200",
  STUDENT: "bg-slate-100 text-slate-600 border-slate-200",
};

export default function UsersRolesPage() {
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [rolesCatalog, setRolesCatalog] = useState<RoleDefinition[]>(BUILT_IN_ROLES);
  const [isCentral, setIsCentral] = useState(false);
  const [colleges, setColleges] = useState<CollegeItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");

  // Create User Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState("PRINCIPAL");
  const [newCollegeId, setNewCollegeId] = useState("");
  const [creating, setCreating] = useState(false);

  // Edit User Modal
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [editName, setEditName] = useState("");
  const [editRole, setEditRole] = useState("");
  const [editActive, setEditActive] = useState(true);
  const [editPassword, setEditPassword] = useState("");
  const [updating, setUpdating] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [usersRes, permsRes] = await Promise.all([
        fetch("/api/admin/users"),
        fetch("/api/admin/permissions"),
      ]);

      if (!usersRes.ok) {
        const err = await usersRes.json().catch(() => ({ error: "Access denied" }));
        setErrorMsg(err.error || "Unable to load users list.");
        setLoading(false);
        return;
      }

      const usersData = (await usersRes.json()) as UserRecord[];
      setUsers(Array.isArray(usersData) ? usersData : []);

      if (permsRes.ok) {
        const permsData = await permsRes.json();
        if (Array.isArray(permsData.rolesCatalog)) {
          setRolesCatalog(permsData.rolesCatalog);
        }
        const centralFlag = Boolean(permsData.isCentral);
        setIsCentral(centralFlag);
        if (centralFlag) {
          fetch("/api/chte/colleges")
            .then((r) => (r.ok ? r.json() : []))
            .then((cols) => {
              if (Array.isArray(cols)) {
                setColleges(
                  cols.map((c: { id: string; name: string; code: string }) => ({
                    id: c.id,
                    name: c.name,
                    code: c.code,
                  }))
                );
              }
            })
            .catch(() => {});
        }
      }
      setErrorMsg("");
    } catch {
      setErrorMsg("Failed to fetch users & roles directory.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadAll();
    };
    run();
    return () => {
      active = false;
    };
  }, [loadAll]);

  const roleMap = useMemo(() => {
    const map = new Map<string, RoleDefinition>();
    for (const r of rolesCatalog) {
      map.set(r.key, r);
    }
    return map;
  }, [rolesCatalog]);

  const assignableRoles = useMemo(
    () =>
      rolesCatalog.filter((r) => {
        if (!isCentral && (r.key === "CHTE_ADMIN" || r.key === "SUPER_ADMIN")) {
          return false;
        }
        return true;
      }),
    [rolesCatalog, isCentral]
  );

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== "ALL" && u.role !== roleFilter) return false;
      if (statusFilter === "ACTIVE" && !u.isActive) return false;
      if (statusFilter === "INACTIVE" && u.isActive) return false;
      if (!q) return true;
      const roleLabel = roleMap.get(u.role)?.label?.toLowerCase() || "";
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q) ||
        roleLabel.includes(q)
      );
    });
  }, [users, roleFilter, statusFilter, search, roleMap]);

  const stats = useMemo(() => {
    const total = users.length;
    const activeCount = users.filter((u) => u.isActive).length;
    const staffCount = users.filter((u) => u.role !== "STUDENT").length;
    const customCount = users.filter((u) => roleMap.get(u.role)?.isCustom).length;
    return { total, activeCount, staffCount, customCount };
  }, [users, roleMap]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          email: newEmail.trim(),
          password: newPassword,
          role: newRole,
          collegeId: newCollegeId || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to create user account.");
      } else {
        setCreateOpen(false);
        setNewName("");
        setNewEmail("");
        setNewPassword("");
        setSuccessMsg(`Created account "${data.email}" with role ${data.role}.`);
        await loadAll();
      }
    } catch {
      setErrorMsg("Network error while creating user account.");
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (u: UserRecord) => {
    setEditingUser(u);
    setEditName(u.name);
    setEditRole(u.role);
    setEditActive(u.isActive);
    setEditPassword("");
    setErrorMsg("");
    setSuccessMsg("");
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setUpdating(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await fetch(`/api/admin/users/${editingUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim(),
          role: editRole,
          isActive: editActive,
          newPassword: editPassword.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to update user account.");
      } else {
        setEditingUser(null);
        setSuccessMsg(`Updated user "${data.name}" (${data.role}).`);
        await loadAll();
      }
    } catch {
      setErrorMsg("Network error while updating user account.");
    } finally {
      setUpdating(false);
    }
  };

  const handleQuickToggleStatus = async (u: UserRecord) => {
    const nextState = !u.isActive;
    const actionWord = nextState ? "reactivate" : "suspend";
    if (!confirm(`Are you sure you want to ${actionWord} "${u.name}"?`)) return;

    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await fetch(`/api/admin/users/${u.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextState }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not change account status.");
      } else {
        setSuccessMsg(
          `${nextState ? "Activated" : "Suspended"} account "${u.name}".`
        );
        await loadAll();
      }
    } catch {
      setErrorMsg("Network error while toggling user status.");
    }
  };

  if (loading) {
    return (
      <div className="p-8 max-w-7xl mx-auto">
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center shadow-sm">
          <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm font-bold text-slate-600">Loading Users & Roles...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#090E24] via-slate-900 to-indigo-950 rounded-3xl p-6 text-white shadow-xl border border-white/10">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-indigo-500/20 text-indigo-200 border border-indigo-400/30">
              <Users className="w-3.5 h-3.5" />
              Staff & Access Governance
            </span>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              Users & Institutional Role Assignment
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
              Create college user accounts and assign built-in roles (Principal, Vice Principal, Controller, BS Coordinator, Accounts Officer, Superintendent, EB Branch) or any custom role.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/admin/permissions"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/20 transition-all"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              Configure Role Matrix
            </Link>
            <button
              type="button"
              onClick={() => {
                setErrorMsg("");
                setSuccessMsg("");
                setCreateOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 text-xs font-black shadow-lg shadow-emerald-500/25 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              Create User & Assign Role
            </button>
          </div>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase">Total Accounts</div>
          <div className="text-2xl font-black text-slate-900 mt-1">{stats.total}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase">Active Users</div>
          <div className="text-2xl font-black text-emerald-600 mt-1">{stats.activeCount}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase">Staff & Governance</div>
          <div className="text-2xl font-black text-indigo-600 mt-1">{stats.staffCount}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase">Custom Role Users</div>
          <div className="text-2xl font-black text-purple-600 mt-1">{stats.customCount}</div>
        </div>
      </div>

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

      {/* Search & Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by user name, email, or role..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="ALL">All Roles</option>
            {rolesCatalog.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label} ({r.key})
              </option>
            ))}
            <option value="STUDENT">Student (STUDENT)</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "ALL" | "ACTIVE" | "INACTIVE")}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active Only</option>
            <option value="INACTIVE">Suspended Only</option>
          </select>
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white text-[11px] font-black uppercase tracking-wider">
                <th className="py-3.5 px-5">Name & Email</th>
                <th className="py-3.5 px-4">Assigned Role</th>
                <th className="py-3.5 px-4">Campus</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4">Created</th>
                <th className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredUsers.map((u) => {
                const roleMeta = roleMap.get(u.role);
                const badgeColor =
                  ROLE_BADGE_COLORS[u.role] ||
                  (roleMeta?.isCustom
                    ? "bg-purple-100 text-purple-800 border-purple-200"
                    : "bg-blue-100 text-blue-800 border-blue-200");

                return (
                  <tr key={u.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-5">
                      <div className="font-extrabold text-slate-900">{u.name}</div>
                      <div className="text-[11px] text-slate-500 font-mono">{u.email}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-black border ${badgeColor}`}
                      >
                        {roleMeta?.label || u.role}
                      </span>
                      <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                        {u.role}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      {u.college ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700">
                          <Building2 className="w-3.5 h-3.5 text-slate-400" />
                          {u.college.code}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">Central / Global</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      {u.isActive ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-black">
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-50 text-red-700 border border-red-200 text-[10px] font-black">
                          Suspended
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-slate-500 font-medium">
                      {new Date(u.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-[11px] border border-indigo-200 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit / Role
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickToggleStatus(u)}
                          title={u.isActive ? "Suspend Account" : "Reactivate Account"}
                          className={`p-1.5 rounded-xl border cursor-pointer ${
                            u.isActive
                              ? "bg-red-50 hover:bg-red-100 text-red-600 border-red-200"
                              : "bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200"
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400 font-bold">
                    No matching user accounts found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create User Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-emerald-400" />
                <h3 className="text-base font-black">Create Staff Account & Assign Role</h3>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Prof. Muhammad Ali"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Official Email *
                </label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="principal@gpgcq.edu.pk"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Initial Password * (min 6 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter secure password"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Assign Role *
                </label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-bold bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {assignableRoles.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.label} ({r.badge})
                    </option>
                  ))}
                  <option value="STUDENT">Student Portal User (STUDENT)</option>
                </select>
              </div>
              {isCentral && colleges.length > 0 && (
                <div>
                  <label className="block text-xs font-extrabold text-slate-700 mb-1">
                    Assign to College
                  </label>
                  <select
                    value={newCollegeId}
                    onChange={(e) => setNewCollegeId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-bold bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">Global / Central HEMIS</option>
                    {colleges.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-md shadow-emerald-500/20 cursor-pointer disabled:opacity-50"
                >
                  {creating ? "Creating..." : "Create Account"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit User Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Edit3 className="w-5 h-5 text-indigo-300" />
                <h3 className="text-base font-black">Edit User & Role Assignment</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUpdateUser} className="p-6 space-y-4">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <div className="font-bold text-slate-800">{editingUser.email}</div>
                <div className="text-[11px] text-slate-500">
                  Update assigned institutional role, name, or password.
                </div>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Assigned Role *
                </label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-bold bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {assignableRoles.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.label} ({r.badge})
                    </option>
                  ))}
                  <option value="STUDENT">Student Portal User (STUDENT)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1 inline-flex items-center gap-1">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                  Reset Password (optional)
                </label>
                <input
                  type="password"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder="Leave blank to keep existing password"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editActive}
                  onChange={(e) => setEditActive(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                <span className="text-xs font-bold text-slate-800">
                  Account Active (can log into College CMS)
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updating}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-md shadow-indigo-500/20 cursor-pointer disabled:opacity-50"
                >
                  {updating ? "Updating..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
