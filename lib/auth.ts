import "server-only";
import type { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import CredentialsProvider from "next-auth/providers/credentials";
import { script } from "./server";
import { googleLogin } from "./access";
import { passwordLogin } from "./password";
export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: "E-mail e senha",
      credentials: { email: { type: "email" }, password: { type: "password" } },
      authorize: (credentials) => passwordLogin(credentials, script),
    }),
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
      if (account?.provider === "credentials") return true;
      return googleLogin(
        account?.provider,
        account?.providerAccountId,
        profile,
        script,
      );
    },
    jwt({ token, account }) {
      if (account) token.actor = account.providerAccountId;
      return token;
    },
    session({ session, token }) {
      const actor = token.actor ?? token.googleSub;
      session.actor = typeof actor === "string" ? actor : undefined;
      return session;
    },
  },
};
