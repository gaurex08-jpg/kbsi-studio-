import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function middleware(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|classdata\\.tpk|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
