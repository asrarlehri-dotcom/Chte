import { getToken } from "next-auth/jwt";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const CENTRAL_ADMIN_ROLES = new Set(["CHTE_ADMIN", "SUPER_ADMIN"]);
const GOVERNANCE_ADMIN_ROLES = new Set(["CHTE_ADMIN", "SUPER_ADMIN", "COLLEGE_ADMIN"]);

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const protectedPrefixes = ["/chte", "/admin", "/intermediate", "/bs", "/faculty", "/student", "/dashboard"];
  const isProtected = protectedPrefixes.some((p) => path.startsWith(p));

  if (!isProtected) {
    return NextResponse.next();
  }

  const secret = process.env.NEXTAUTH_SECRET || "college_cms_secure_secret_2026";
  const hasSecureCookie = !!req.cookies.get("__Secure-next-auth.session-token");
  const isHttps = req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https" || hasSecureCookie;

  let token = await getToken({ req, secret, secureCookie: isHttps });
  if (!token && !isHttps) {
    token = await getToken({ req, secret, secureCookie: true });
  } else if (!token && isHttps) {
    token = await getToken({ req, secret, secureCookie: false });
  }

  if (!token) {
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("callbackUrl", path);
    return NextResponse.redirect(loginUrl);
  }

  const userRole = (token.role as string) || "";
  if (!userRole || userRole === "GUEST") {
    return NextResponse.redirect(new URL("/unauthorized", req.url));
  }

  // Super admins and CHTE master admins have unrestricted access
  if (CENTRAL_ADMIN_ROLES.has(userRole)) return NextResponse.next();

  // Central HEMIS routes
  if (path.startsWith("/chte")) {
    return NextResponse.redirect(new URL("/unauthorized", req.url));
  }

  // Role & User Governance routes are strictly limited to College Admin and Central Admins
  if (path.startsWith("/admin/permissions") || path.startsWith("/admin/users")) {
    if (!GOVERNANCE_ADMIN_ROLES.has(userRole)) {
      return NextResponse.redirect(new URL("/unauthorized", req.url));
    }
    return NextResponse.next();
  }

  // Student portal routes
  if (path.startsWith("/student")) {
    if (userRole !== "STUDENT") {
      return NextResponse.redirect(new URL("/unauthorized", req.url));
    }
    return NextResponse.next();
  }

  // Students cannot access internal admin, intermediate staff, or faculty workspaces
  if (
    userRole === "STUDENT" &&
    (path.startsWith("/admin") || path.startsWith("/intermediate") || path.startsWith("/faculty"))
  ) {
    return NextResponse.redirect(new URL("/unauthorized", req.url));
  }

  // All built-in staff roles (Principal, Vice Principal, Controller, BS Coordinator,
  // Accounts Officer, Superintendent, EB Branch, Admin, Faculty) and custom roles proceed
  // to page-level & API-level permission checks configured in the Role Matrix.
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/chte/:path*",
    "/admin/:path*",
    "/intermediate/:path*",
    "/bs/:path*",
    "/faculty/:path*",
    "/student/:path*",
    "/dashboard/:path*",
  ],
};
