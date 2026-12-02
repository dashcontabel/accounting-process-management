import { Login } from "@/components/Login";
import { loginMessage } from "@/lib/login-message";
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  return <Login error={loginMessage((await searchParams).error)} />;
}
