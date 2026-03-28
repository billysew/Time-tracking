import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

export default async function RootPage() {
  const session = await auth();

  if (!session) {
    redirect("/login");
  }

  const isManager =
    session.user.role === "MANAGER" || session.user.role === "ADMIN";

  redirect(isManager ? "/dashboard" : "/submit");
}
