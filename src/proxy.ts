import { auth } from "@/lib/auth";
import { NextResponse } from "next/server";

export default auth((req) => {
  const { nextUrl, auth: session } = req;

  const isLoggedIn = !!session;
  const isAuthPage = nextUrl.pathname === "/login";
  const isDashboard = nextUrl.pathname.startsWith("/dashboard");
  const isSubmit = nextUrl.pathname.startsWith("/submit");
  const isApi = nextUrl.pathname.startsWith("/api");

  // Skip middleware for API routes (handled at route level)
  if (isApi) return NextResponse.next();

  // Redirect logged-in users away from login
  if (isLoggedIn && isAuthPage) {
    const isManager =
      session?.user?.role === "MANAGER" || session?.user?.role === "ADMIN";
    return NextResponse.redirect(
      new URL(isManager ? "/dashboard" : "/submit", nextUrl)
    );
  }

  // Redirect unauthenticated users to login
  if (!isLoggedIn && (isDashboard || isSubmit)) {
    return NextResponse.redirect(new URL("/login", nextUrl));
  }

  // Block employees from dashboard
  if (isDashboard && isLoggedIn) {
    const isManager =
      session?.user?.role === "MANAGER" || session?.user?.role === "ADMIN";
    if (!isManager) {
      return NextResponse.redirect(new URL("/submit", nextUrl));
    }
  }

  return NextResponse.next();
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
