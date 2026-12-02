import "next-auth";
declare module "next-auth" {
  interface Session {
    googleSub?: string;
  }
}
