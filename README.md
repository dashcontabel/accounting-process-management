# Barros e Sá — Gestão de Processos Contábeis e Fiscais

Aplicação Next.js com App Router e TypeScript para o board compartilhado da Barros e Sá. O navegador usa a sessão Google do NextAuth para chamar o servidor Next.js. O servidor consulta o Apps Script por POST e o script lê ou altera a planilha. O estado é mantido em cache por usuário e atualizado automaticamente; **Menu da conta → Atualizar board** força uma nova leitura.

## Rodar localmente

Use Node.js 22.12 ou posterior e npm. No PowerShell, na raiz do projeto, execute:

```powershell
npm ci
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
```

Preencha o arquivo com os valores de homologação descritos abaixo e execute `npm run dev`. Abra `http://localhost:3000`. O login depende da integração configurada. Os dados fictícios ficam nos testes e são mantidos em memória.

| Variável privada | Valor |
| --- | --- |
| `NEXTAUTH_URL` | Origem exata da aplicação, incluindo protocolo e porta quando aplicável |
| `NEXTAUTH_SECRET` | Segredo aleatório exclusivo do ambiente para assinar e criptografar sessões |
| `GOOGLE_CLIENT_ID` | ID completo do cliente OAuth do tipo aplicação Web, incluindo o sufixo `.apps.googleusercontent.com` |
| `GOOGLE_CLIENT_SECRET` | Segredo correspondente ao cliente Google |
| `BOARD_API_URL` | URL completa da implantação do Apps Script terminada em `/exec` |
| `BOARD_API_SECRET` | Mesmo valor da propriedade privada do script, com pelo menos 32 caracteres |

Gere um valor independente para cada segredo com `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Guarde os valores no gerenciador de segredos e nas variáveis privadas de cada ambiente. O navegador recebe apenas dados operacionais e a identidade e o perfil da própria sessão no board. O acesso à tabela de usuários exige a operação administrativa específica.

## Preparar a planilha e a API

1. Para homologação, faça uma cópia da planilha e abra **Extensões → Apps Script** nessa cópia. Use um projeto Apps Script independente do projeto de produção. Cada projeto terá suas próprias propriedades, autorização e implantação.
2. No editor, substitua o código pelo conteúdo de [Barros-e-Sa-Apps-Script.gs](apps-script/Barros-e-Sa-Apps-Script.gs). Em **Configurações do projeto**, habilite a exibição de `appsscript.json` e incorpore nele a dependência `sheets` v4 do [manifesto fornecido](apps-script/appsscript.json). Pela interface, a alternativa é **Serviços → + → Google Sheets API**, identificador `Sheets`. Se o script usa um projeto padrão do Google Cloud gerenciado por você, habilite também a Google Sheets API nesse projeto. O serviço grava as mudanças relacionadas em um lote atômico. [Serviços avançados do Apps Script](https://developers.google.com/apps-script/guides/services/advanced) · [Lotes da Sheets API](https://developers.google.com/workspace/sheets/api/guides/batch)
3. Em **Propriedades do script**, defina `BOARD_SPREADSHEET_ID` com o ID da planilha desse ambiente e `BOARD_API_SECRET` com o segredo correspondente. O ID está entre `/d/` e `/edit` na URL da planilha. O script exige essa propriedade para selecionar o destino.
4. Execute `prepararUsuarios` no editor como proprietário e conceda as permissões. Essa função cria a aba **Usuários**, caso esteja ausente. Também é possível criá-la manualmente. Use os cinco cabeçalhos abaixo e formate as colunas como **Texto simples**, inclusive `googleSub`.
5. Na primeira linha de dados de **Usuários**, cadastre o primeiro administrador diretamente na planilha. Use um ID textual único e estável, o e-mail real autorizado, `googleSub` vazio, perfil `Administrador` e `ativo` com texto `true`. O primeiro login verificado preenche o identificador Google. Para desativar, use `false`. A gestão no aplicativo permite cadastrar e alterar perfil ou situação e protege o último administrador ativo.
6. Execute `verificarInstalacao`. Confira a quantidade de registros e se o segredo está configurado. O GET de saúde do web app retorna apenas o nome do serviço.
7. Em **Implantar → Nova implantação → Aplicativo da Web**, selecione executar **como proprietário** e acesso **Qualquer pessoa**, para permitir a chamada servidor a servidor autenticada pelo segredo. Copie a URL `/exec`. Para atualizar o mesmo endereço depois, use **Implantar → Gerenciar implantações → Editar → Nova versão → Implantar**. A URL `/dev` serve ao editor e não é o endpoint da aplicação.
8. Confira em **Compartilhar** na planilha quem tem acesso direto ao arquivo. A exportação XLSX da referência foi acessível sem uma sessão Google durante a verificação. Para que as permissões do board governem a consulta aos dados, restrinja a planilha e suas cópias aos administradores que precisam operar diretamente no Google Drive. O compartilhamento do arquivo e o acesso ao web app são configurações independentes.
9. Faça uma cópia da planilha e execute `prepararKanban` no editor do Apps Script antes de publicar a nova versão. Ela cria as abas **Kanban Etapas** e **Kanban Tarefas** quando ausentes e sincroniza as etapas com os status operacionais. Na migração do Kanban anterior, preserva IDs e tarefas, converte a etapa padrão A fazer em Pendente e acrescenta status para etapas personalizadas sem correspondência. Etapas ambíguas ou referências inválidas interrompem a migração para correção manual; repita a função após corrigir. Em seguida publique uma nova versão do Apps Script.
10. Execute `prepararCache` como proprietário no editor do projeto Apps Script vinculado à planilha e conceda as permissões solicitadas. A função instala gatilhos de edição e alteração da planilha para invalidar o cache; executá-la novamente pela mesma conta não duplica esses gatilhos. Confira em **Gatilhos** se ambos estão ativos e se apontam para `invalidarCachePlanilha`. Publique a nova versão do Apps Script **antes** de atualizar a aplicação Next.js. Repita a configuração separadamente em homologação e produção.

| Aba | Cabeçalhos observados ou exigidos |
| --- | --- |
| Clientes | id, codigo, nome, cnpj, tipo, regime, responsavel, email, telefone, status, observacoes |
| Demandas | id, numero, cliente, cnpj, obrigacao, competencia, dtSolicitacao, vencimento, prazoEntrega, status, prioridade, responsavel, observacoes |
| Listas | Lista, Chave ou ordem, Valor |
| Configuração | Campo, Valor |
| Usuários | id, email, googleSub, perfil, ativo |
| Kanban Etapas | id, nome |
| Kanban Tarefas | id, titulo, descricao, etapa, responsavel |

A exportação lida continha ainda a aba vazia **Página1**. A conferência encontrou **53 clientes, 14 demandas e diasAlerta igual a 5**. A aba **Usuários** é acrescentada na atualização. Preserve os dados existentes. A API lê os valores exibidos nas tabelas e grava identificadores e conteúdo operacional como texto literal, inclusive números com zeros à esquerda.

## Erros e apontamentos no Kanban

O quadro mostra demandas da aba **Demandas** e tarefas criadas em **Nova tarefa**. Somente as tarefas criadas no quadro geram linhas em **Kanban Tarefas**. O seletor no cartão permite vincular ou desvincular uma tarefa de qualquer usuário ativo da aba **Usuários**. Administradores e operadores também podem alterar o responsável de uma demanda usando os nomes de **Parâmetros e Listas**.

Atualize o Apps Script e execute `prepararKanban` para criar a aba **Kanban Registros**. Nos cartões de tarefas e demandas, **Erros e apontamentos** abre o histórico e permite adicionar um registro com tipo e descrição. O servidor preenche o autor e a data. Os registros acompanham o cartão quando ele muda de etapa, e a planilha conserva o histórico de cartões excluídos.

## Google OAuth e Vercel

### Entrada com e-mail e senha

1. Em um ambiente já em uso, publique primeiro a nova versão do Apps Script na implantação existente. Ela aceita os cinco cabeçalhos atuais da aba **Usuários**. Em seguida, execute `prepararUsuarios` no editor para acrescentar `passwordHash`. Essa ordem mantém o login Google disponível durante a migração, pois a versão anterior esperava exatamente cinco cabeçalhos.
2. No board, um administrador pode definir ou substituir a senha em **Usuários**. O campo em branco preserva a senha atual. Para revogar apenas essa forma de entrada, use **Remover acesso por senha**. Trocar ou remover a senha invalida as sessões iniciadas com ela. Os perfis e a situação da conta são compartilhados com a entrada pelo Google.
3. Se o primeiro administrador precisar começar por e-mail e senha, execute `npx tsx scripts/generate-initial-password.ts` em um terminal privado. Cadastre o usuário diretamente na planilha como `Administrador` ativo, deixe `googleSub` vazio e preencha `passwordHash` com o hash gerado. Use a senha inicial exibida pelo comando para entrar pelo formulário. A coluna recebe somente o hash.

As senhas definidas pelo administrador têm de 12 a 128 caracteres. A recuperação é feita por um administrador, pela substituição da senha no cadastro. Restrinja o compartilhamento da planilha antes de configurar senhas, pois a coluna de hashes fica na aba **Usuários**.

Em desenvolvimento, o Next.js carrega as credenciais de `.env.local`. Mantenha `.env.example` como modelo compartilhável. Se a tela de login indicar que o Apps Script está desatualizado, confira a implantação associada a `BOARD_API_URL`. A versão original já implementava `board.read`. Para autenticar contas, o mesmo endpoint precisa oferecer `usuarios.login` e `usuarios.session` e apontar para uma planilha com a aba **Usuários**.

1. No Google Cloud, configure a tela de consentimento e crie credenciais OAuth do tipo **Aplicativo da Web**. Se o aplicativo OAuth estiver em teste com público externo, adicione as contas de homologação à lista de usuários de teste.
2. Cadastre no Google as origens usadas e os URIs de redirecionamento exatos. Para local, use `http://localhost:3000/api/auth/callback/google`. Para homologação e produção, use `https://<domínio-do-ambiente>/api/auth/callback/google`. O login solicita `openid email profile`. A Agenda é aberta por link de evento. [Configuração do provedor Google](https://next-auth.js.org/providers/google)
3. Importe o projeto na Vercel com o preset **Next.js**, diretório raiz deste projeto, Node.js 22.x ou 24.x e build `npm run build`. Escolha um domínio estável para a branch de Preview usada na homologação. Acesse essa origem ao testar o login.
4. Em **Settings → Environment Variables**, cadastre as seis variáveis para cada ambiente. Em **Preview**, aponte para o `/exec` da cópia de homologação. Em **Production**, use o `/exec` e o segredo da planilha original. As URLs de autenticação também devem corresponder ao domínio em que o usuário está entrando. Faça novo deploy após mudar variáveis ou callbacks. [Variáveis de ambiente da Vercel](https://vercel.com/docs/environment-variables)
5. Antes do primeiro uso operacional de produção, disponibilize as variáveis privadas desse ambiente em um terminal confiável e execute `npm run check:read`. Esse comando realiza somente `board.read`, valida a resposta e as versões e exibe contagens e prazo de alerta. Compare com a referência da migração considerando alterações legítimas posteriores. Faça os ensaios de escrita exclusivamente na cópia de homologação.

## Permissões e consistência

| Operação no board | Administrador | Operador | Consulta |
| --- | --- | --- | --- |
| Consultar painel, tabelas, avisos, Agenda e impressão | Sim | Sim | Sim |
| Criar e editar clientes e demandas, alterar status | Sim | Sim | — |
| Movimentar demandas pelo Kanban (altera o status operacional) | Sim | Sim | Sim |
| Excluir cliente ou demanda | Sim | — | — |
| Alterar listas, parâmetros, usuários ou operar backup | Sim | — | — |
| Criar, editar e movimentar tarefas do Kanban | Sim | Sim | Sim |
| Gerenciar etapas ou excluir tarefas do Kanban | Sim | — | — |

O servidor reconsulta o usuário ativo pelo `sub` em cada chamada. A API atualizada repete a autorização do ator dentro do lock da operação. O JWT não carrega uma autorização duradoura. A API privada mantém o contrato original dos backends que usam o segredo. O navegador não pode encaminhar ações de login interno, indicar outro ator ou definir segredos no JSON.

## Cache e atualização automática

As leituras de board e Kanban usam o Data Cache do Next.js, separado por usuário, ambiente e revisão compartilhada da planilha. A revisão muda antes de cada gravação pelo Apps Script e nos gatilhos instalados para edições manuais ou alterações estruturais no Google Sheets. Falhar ao atualizar a revisão impede a gravação pelo aplicativo. Leituras de exportação de backup não usam o cache.

Dentro de uma sessão aberta, os menus de painel, demandas, clientes e parâmetros reutilizam o board já carregado. Ao voltar ao Kanban, seus dados também são reutilizados em memória até a próxima atualização do board; leituras simultâneas do Kanban compartilham a mesma requisição. Mudanças detectadas, a atualização manual e a recarga periódica invalidam essa cópia. A listagem administrativa de usuários continua sendo consultada ao abrir o menu ou usar **Atualizar**.

Em telas de até 768 px, o botão **Menu** abre a navegação; a seleção de uma opção ou a tecla Escape a fecha. O layout tolera atributos adicionados por extensões ao elemento `html` antes da hidratação: o aviso é suprimido apenas nesse elemento, não nos componentes internos. Se outros avisos de hidratação aparecerem, teste também sem extensões.

Telas abertas e visíveis verificam a revisão a cada cinco segundos e recarregam os dados quando ela muda; ao voltar para uma aba, verificam novamente. Como proteção para gatilhos atrasados ou ausentes, uma tela visível também tenta recarregar a cada 30 segundos, usando uma nova chave de cache. Esses tempos dependem da disponibilidade da rede, do Apps Script, dos gatilhos e do navegador; não são garantia de atualização instantânea. A verificação consulta o Apps Script e a aba de usuários para manter a revogação e a mudança de perfil efetivas; ela evita leituras completas repetidas da planilha, mas não elimina chamadas ao serviço. Uma falha de sincronização é exibida na interface.

Os gatilhos do Google não cobrem de forma confiável alterações por APIs, outros scripts ou recálculos de fórmulas. Se essas origens forem usadas futuramente, devem participar da invalidação ou contar com a atualização periódica de proteção. A propriedade privada `BOARD_CACHE_REVISION` é gerenciada pelo script e não deve ser editada manualmente. Os caches antigos expiram por tempo; a revisão impede que outras instâncias da Vercel reutilizem entradas de uma versão anterior depois de consultar a revisão atual.

Criações têm ID estável enquanto o formulário permanece aberto. Diante de timeout, confira a lista antes de repetir a mesma tentativa. Edições, movimentações e exclusões usam a versão por tabela e ID do script original. Com conflito, a interface recarrega a versão atual e, no editor, mostra os campos que diferem e preserva o rascunho para revisão.

Renomear cliente atualiza o nome nas demandas vinculadas. A exclusão verifica nome e documento normalizado. Renomear uma opção de lista atualiza seus usos, inclusive prioridades e responsáveis de clientes. Remover uma opção usada exige reatribuir os registros primeiro. As linhas `periodicidades` associam obrigações a prazos e as linhas adicionais `statusBase` preservam o significado operacional dos status renomeados.

O Kanban apresenta demandas existentes e tarefas independentes nas mesmas colunas, correspondentes aos status operacionais. Demandas novas usam Pendente como status inicial; demandas já existentes permanecem em seu status atual. Todos os perfis podem mover demandas pelo Kanban, atualizando o status no controle e nos indicadores, e criar, editar e movimentar tarefas independentes. As tarefas podem ser atribuídas a usuários ativos. Arraste os cartões ou selecione o destino. Administradores podem adicionar, renomear, reordenar e remover etapas vazias e excluir tarefas; alterações de etapas também alteram os status operacionais. A etapa de backlog não pode ser removida. Uma tarefa atribuída a usuário posteriormente desativado mantém essa atribuição, identificada como usuário inativo. Mudanças simultâneas são verificadas por versão; atualize o quadro e revise o rascunho em caso de conflito. O backup JSON existente não inclui tarefas nem etapas do Kanban; mantenha cópias da planilha para preservá-las.

## Avisos, Agenda e backup

- O painel mantém os indicadores globais. Selecionar um responsável abre as atribuições em ordem de vencimento. A central agrupa por responsável e considera vencimentos passados ou no intervalo inclusivo até `diasAlerta`. Concluídas, canceladas e demandas sem vencimento ficam fora. O valor zero destaca atrasadas e vencimentos de hoje.
- Com permissão do navegador, há um aviso agregado ao abrir o board com pendências e ao acionar as notificações. Navegadores que exigem gesto do usuário usam o botão de ativação. A central permanece disponível.
- A Agenda abre a tela de confirmação do Google com um evento de dia inteiro no vencimento e término exclusivo no dia seguinte. O painel abre uma aba por demanda aberta com vencimento daquele responsável e pede confirmação acima de cinco abas. O navegador pode solicitar permissão para pop-ups. **Salvar e adicionar ao Google Agenda** aguarda a gravação da demanda. **Imprimir** usa a aba e os filtros atuais e permite salvar em PDF pelo navegador.
- O JSON exportado inclui clientes, demandas, listas e configuração. A prévia de importação classifica os registros por linha e ID. Ao confirmar, a API aplica os novos em um lote, preserva duplicados e conflitantes e valida a assinatura da prévia. Se a classificação mudar, é necessário revisar novamente. A interface permite baixar os registros conflitantes com o motivo. Listas e configuração do arquivo exportado servem para consulta. A importação aceita clientes e/ou demandas, até 1.000 registros por tabela e arquivo de até 1,95 MB.

## Validação

```powershell
npm ci
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Para usar um Chrome já instalado, defina `CHROME_PATH` com o caminho do executável antes de `npm run test:e2e`. O teste requer um build atualizado. Ele inicia um servidor Next e um simulador do Apps Script em portas locais temporárias, cria sessões de teste assinadas e encerra os processos ao terminar. Os testes de integração executam o código de produção do arquivo `.gs` com um adaptador de Sheets em memória, incluindo a lógica de permissão, concorrência, backup e escrita literal. O teste do navegador percorre a aplicação compilada em 1440 × 900 e 390 × 844.

Para verificar também os avisos de hidratação emitidos em desenvolvimento, execute o mesmo teste com `BOARD_E2E_DEV=1` no ambiente e sem outro `next dev` ativo neste projeto. O teste simula um atributo inserido no `html` antes da hidratação.

**Homologação com o Google real.** Autorize duas contas na cópia, uma Administrador e outra Operador, e entre em perfis de navegador independentes. Com o operador, crie uma demanda fictícia. Recarregue como administrador, mude o status e confirme a mudança após recarregar como operador. Abra o mesmo registro nas duas sessões para verificar o conflito de edição. Rode uma prévia de backup e confira que as linhas da cópia só mudam após confirmação. Confira os zeros à esquerda no código, documento, número, telefone e competência.

Altere o operador para Consulta com a sessão aberta e faça uma nova tentativa de gravação. Desative essa conta e recarregue o board. Verifique também o login de uma conta Google sem autorização na aba. Execute esses passos somente depois de configurar os callbacks, o projeto de homologação e suas contas. A verificação com o serviço publicado original alcançou o GET de saúde, e a contagem de migração veio da exportação da própria planilha. O POST autenticado de produção requer o segredo privado do ambiente.
