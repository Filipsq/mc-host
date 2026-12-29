import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "./auth.config";

// Only reads the session, so it uses the database-free part of the setup.
const { auth } = NextAuth(authConfig);

/** Signed out on a panel page (a link in an email, a session that ran out): to the log-in page, and back after it. */
export const middleware = auth((req) => {
  // Actions and the page's own fetches answer for themselves.
  if (req.auth || req.method !== "GET") return;
  const { pathname, search } = req.nextUrl;
  const login = new URL("/login", req.nextUrl);
  login.searchParams.set("callbackUrl", pathname + search);
  return NextResponse.redirect(login);
});

export const config = { matcher: ["/dashboard/:path*"] };
