const messages = new Map<string, string>([
  ["CredentialsSignin", "E-mail ou senha inválidos. Se você fez várias tentativas, aguarde alguns minutos."],
  [
    "AccessDenied",
    "Acesso recusado. Use uma conta Google verificada com cadastro ativo na aba Usuários.",
  ],
  [
    "BoardDeployment",
    "O Apps Script está desatualizado. O administrador precisa publicar a versão com as operações de usuários na URL /exec deste ambiente.",
  ],
  [
    "BoardUsers",
    "O cadastro de usuários da planilha está indisponível. O administrador precisa conferir a aba Usuários e seus cabeçalhos.",
  ],
  [
    "BoardIntegration",
    "O servidor não conseguiu autenticar a consulta de usuários. O administrador precisa conferir a URL /exec e o segredo do Apps Script.",
  ],
  [
    "BoardUnavailable",
    "O serviço da planilha não respondeu à consulta de acesso. Tente novamente em instantes.",
  ],
  [
    "OAuthSignin",
    "Não foi possível iniciar o login no Google. Confira as credenciais OAuth configuradas neste ambiente.",
  ],
  [
    "OAuthCallback",
    "Não foi possível concluir a autenticação no Google. Tente entrar novamente. Se persistir, confira a URL de callback no Google Cloud.",
  ],
  [
    "Configuration",
    "O login está pendente de configuração no servidor. Confira as variáveis do NextAuth e do Google OAuth.",
  ],
]);

export function loginMessage(error?: string | string[]) {
  if (!error) return undefined;
  return (
    (typeof error === "string" && messages.get(error)) ||
    "Não foi possível concluir o login. Tente entrar novamente."
  );
}
