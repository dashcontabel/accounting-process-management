import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { BoardApp } from "@/components/BoardApp";
export const dynamic = "force-dynamic";
export default async function Home() {
  if (!(await getServerSession(authOptions))?.googleSub) redirect("/login");
  return <BoardApp />;
}
