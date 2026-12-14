"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  CheckCheck,
  KanbanSquare,
  LayoutDashboard,
  LogOut,
  Mail,
  Shield,
  UserCheck,
} from "lucide-react";
import { apiFetch, NotificationOut } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { InstallPwaBanner } from "@/components/InstallPwaBanner";

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout, refreshUser } = useAuth();
  const pathname = usePathname();
  const [notifications, setNotifications] = useState<NotificationOut[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [currPwd, setCurrPwd] = useState("1234");
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [pwdErr, setPwdErr] = useState("");
  const [pwdSaving, setPwdSaving] = useState(false);

  const loadNotifications = async () => {
    try {
      const items = await apiFetch<NotificationOut[]>("/api/notifications");
      setNotifications(items);
    } catch {
      // ignore transient
    }
  };

  useEffect(() => {
    if (user) {
      loadNotifications();
    }
  }, [user, pathname]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Cargando CRM Secretaría General...
      </div>
    );
  }

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const navItems = [
    { href: "/", label: "Control", icon: LayoutDashboard },
    { href: "/tablero", label: "Tablero", icon: KanbanSquare },
    { href: "/correos", label: "Correos", icon: Mail },
    ...(user.role === "supervisor" ? [{ href: "/admin", label: "Admin", icon: Shield }] : []),
  ];

  const handleMarkAllRead = async () => {
    await apiFetch("/api/notifications/read-all", { method: "POST" });
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  const handleFirstLoginPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdErr("");
    if (newPwd.length < 6) {
      setPwdErr("La nueva contraseña debe tener al menos 6 caracteres.");
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdErr("Las contraseñas no coinciden.");
      return;
    }
    setPwdSaving(true);
    try {
      await apiFetch("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ current_password: currPwd, new_password: newPwd }),
      });
      await refreshUser();
    } catch (err) {
      setPwdErr(err instanceof Error ? err.message : "No se pudo actualizar la contraseña");
    } finally {
      setPwdSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-20 md:flex md:pb-0">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:border-r md:border-slate-200 md:bg-navy-900 md:text-white">
        <div className="border-b border-white/10 px-5 py-5">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-gold-500">
            SuperSociedades
          </p>
          <h1 className="mt-1 text-lg font-bold tracking-tight">CRM Secretaría General</h1>
          <p className="mt-0.5 text-xs text-slate-300">Seguimiento y Control Interno</p>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  active
                    ? "bg-white/15 text-white shadow-sm"
                    : "text-slate-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gold-500/20 text-gold-500">
              <UserCheck className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{user.full_name}</p>
              <p className="truncate text-xs text-slate-300">
                {user.role === "supervisor" ? "Supervisor" : "Colaborador"}
              </p>
            </div>
          </div>
          <button
            onClick={logout}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10"
          >
            <LogOut className="h-3.5 w-3.5" />
            Cerrar sesión
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:px-6">
          <div className="flex items-center gap-2 md:hidden">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-navy-900 text-xs font-bold text-gold-500">
              SG
            </span>
            <span className="text-sm font-bold text-navy-900">CRM Sec. General</span>
          </div>
          <div className="hidden text-sm font-medium text-slate-500 md:block">
            Equipo Secretaría General (3 integrantes)
          </div>

          <div className="relative flex items-center gap-2">
            <button
              onClick={() => setNotifOpen((v) => !v)}
              className="relative rounded-xl border border-slate-200 p-2 text-slate-600 transition hover:bg-slate-100"
              aria-label="Notificaciones"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              onClick={logout}
              className="rounded-xl border border-slate-200 p-2 text-slate-600 transition hover:bg-slate-100 md:hidden"
              aria-label="Cerrar sesión"
            >
              <LogOut className="h-4 w-4" />
            </button>

            {notifOpen && (
              <div className="absolute right-0 top-12 z-30 w-80 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl">
                <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Notificaciones
                  </span>
                  {unreadCount > 0 && (
                    <button
                      onClick={handleMarkAllRead}
                      className="inline-flex items-center gap-1 text-xs font-medium text-navy-800 hover:underline"
                    >
                      <CheckCheck className="h-3.5 w-3.5" /> Marcar leídas
                    </button>
                  )}
                </div>
                <div className="max-h-72 space-y-2 overflow-y-auto">
                  {notifications.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-400">Sin notificaciones recientes</p>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`rounded-xl p-2.5 text-xs ${
                          n.is_read ? "bg-slate-50 text-slate-500" : "bg-blue-50/70 font-medium text-slate-800"
                        }`}
                      >
                        <p>{n.message}</p>
                        <p className="mt-1 text-[10px] text-slate-400">
                          {new Date(n.created_at).toLocaleString("es-CO")}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-6">
          <InstallPwaBanner />
          {children}
        </main>
      </div>

      {user.must_change_password && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleFirstLoginPasswordChange}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
          >
            <h3 className="text-base font-bold text-navy-900">
              Cambio de contraseña obligatorio
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Hola <strong>{user.full_name}</strong>, por seguridad debes cambiar tu contraseña
              inicial antes de continuar.
            </p>
            {pwdErr && (
              <div className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {pwdErr}
              </div>
            )}
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Contraseña actual
                </label>
                <input
                  type="password"
                  required
                  value={currPwd}
                  onChange={(e) => setCurrPwd(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 outline-none focus:border-navy-700"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Nueva contraseña (mín. 6 caracteres)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 outline-none focus:border-navy-700"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Confirmar nueva contraseña
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 outline-none focus:border-navy-700"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={pwdSaving}
              className="mt-5 w-full rounded-xl bg-navy-900 py-2.5 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
            >
              {pwdSaving ? "Guardando..." : "Guardar nueva contraseña"}
            </button>
          </form>
        </div>
      )}

      {/* Mobile Bottom Nav Bar */}
      <nav className="pb-safe fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t border-slate-200 bg-white/95 py-1.5 backdrop-blur md:hidden">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center gap-0.5 rounded-xl px-3 py-1 text-[11px] font-medium ${
                active ? "text-navy-900" : "text-slate-400"
              }`}
            >
              <Icon className={`h-5 w-5 ${active ? "text-navy-900" : "text-slate-400"}`} />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
