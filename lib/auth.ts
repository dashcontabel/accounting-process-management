import "server-only";
import type { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import { script } from "./server";
import { googleLogin } from "./access";
export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID || "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
      authorization: {
        params: { scope: "openid email profile", prompt: "select_account" },
      },
    }),
  ],
  session: { strategy: "jwt" },
  secret: process.env.NEXTAUTH_SECRET,
  pages: { signIn: "/login", error: "/login" },
  callbacks: {
    async signIn({ account, profile }) {
      return googleLogin(
        account?.provider,
        account?.providerAccountId,
        profile,
        script,
      );
    },
    jwt({ token, account }) {
      if (account) token.googleSub = account.providerAccountId;
      return token;
    },
    session({ session, token }) {
      session.googleSub =
        typeof token.googleSub === "string" ? token.googleSub : undefined;
      return session;
    },
  },
};
