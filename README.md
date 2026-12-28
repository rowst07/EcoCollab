# EcoCollab

O EcoCollab é uma aplicação colaborativa para apoiar práticas de reciclagem,
reutilização e gestão comunitária de pontos de recolha. Permite descobrir
ecopontos, comunicar problemas, partilhar artigos para doação ou troca e planear
percursos entre vários locais.

A aplicação móvel é construída com Expo e React Native. Existe também uma
interface web, incluindo páginas próprias para administração.

## Funcionalidades

### Utilizadores

- Criar conta e iniciar sessão com email e palavra-passe.
- Consultar e editar o perfil e as preferências da conta.
- Explorar no mapa os pontos de recolha aprovados.
- Pesquisar pontos por nome e filtrar por tipos de resíduos e classificação.
- Consultar detalhes, avaliações e informação de cada ponto.
- Propor novos pontos de recolha, que ficam sujeitos a moderação.
- Enviar reportes sobre problemas num ponto, como contentor cheio,
  danificado, mau odor ou acesso bloqueado. Um reporte pode incluir imagens.
- Receber uma sugestão de classificação de resíduos por IA ao anexar uma
  imagem. A classificação é executada na aplicação nativa; a implementação
  web atual não executa o modelo.
- Publicar e consultar retomas para doação ou troca, com informação como
  descrição, quantidade, condição, localização e fotografias.
- Adicionar pontos e retomas aos favoritos.
- Planear percursos pedestres ou de automóvel, com origem, destino e paragens
  intermédias. O percurso pode ser calculado com otimização da ordem das
  paragens.
- Avaliar o estado de um ponto de recolha.

### Moderação e administração

- Os moderadores dispõem de um painel para acompanhar reportes e pontos
  pendentes, consultar utilizadores e gerir pontos de recolha.
- Os administradores têm páginas web para consultar indicadores e gerir
  utilizadores, reportes e retomas.
- As funções administrativas do backend permitem alterar funções de
  utilizadores e desativar ou reativar contas. Estas operações são validadas
  no servidor e destinam-se a administradores.
- As páginas do painel de administração têm implementações específicas para
  web; a navegação móvel não substitui esse painel.

## Tecnologias

- **Expo SDK 58**, **React Native 0.88** e **React 19**.
- **Expo Router** para navegação baseada em ficheiros.
- **TypeScript** e JavaScript.
- **Firebase Authentication** para autenticação.
- **Cloud Firestore** para perfis, pontos, reportes, retomas e avaliações,
  incluindo subscrições em tempo real.
- **Cloud Functions for Firebase** para operações administrativas no servidor.
- **Cloudinary** para alojar imagens enviadas pela aplicação.
- **Google Maps** para mapas e **Google Routes API** para cálculo de percursos.
- **TensorFlow.js** e **MobileNet** para sugerir a categoria de resíduos a
  partir de uma imagem na aplicação nativa.
- **Expo Notifications** para notificações locais.

## Estrutura do projeto

```text
app/
  SharedScreens/       Autenticação, boas-vindas, perfil e definições
  UserScreens/         Mapa, pontos, reportes, retomas e planeador de rotas
  ModScreens/          Gestão de pontos, reportes e consulta de utilizadores
  AdminScreens/        Painel de administração, principalmente para web
components/            Componentes reutilizáveis, mapas, modais e elementos de UI
constants/             Temas, cores e constantes da aplicação
hooks/                 Hooks de autenticação, permissões, tema e classificação
services/              Firebase, Firestore, uploads, localização, rotas e IA
functions/
  src/                 Código TypeScript das Cloud Functions
  lib/                 JavaScript gerado pelo build das Functions
assets/                Imagens, ícones e fontes
android/               Projeto Android nativo mantido no repositório
```

As rotas da aplicação móvel estão organizadas em `app/`. O layout raiz fornece
os contextos de autenticação e de planeamento de rotas; os diretórios
`SharedScreens`, `UserScreens` e `ModScreens` agrupam os ecrãs por finalidade.
As páginas administrativas usam ficheiros `.web.tsx` para a experiência web.

## Requisitos

- Node.js 20 LTS e npm.
- Expo Go com suporte para **SDK 58** para executar a aplicação sem compilar
  um cliente nativo.
- Para compilar Android localmente: Android Studio, Android SDK e ambiente
  nativo configurado.
- Para compilar iOS localmente: macOS e Xcode.
- Um projeto Firebase e, conforme as funcionalidades utilizadas, configurações
  válidas para Google Maps/Routes API e Cloudinary.

## Executar a aplicação

Na raiz do repositório:

```bash
npm install
npx expo start --clear
```

Abre o projeto no Expo Go através do QR apresentado no terminal. O Expo Go do
telemóvel e o projeto têm de ser compatíveis com o SDK 58.

Comandos disponíveis:

```bash
npm start       # Inicia o servidor Expo
npm run web     # Inicia a versão web
npm run android # Executa a aplicação Android nativa
npm run ios     # Executa a aplicação iOS nativa (macOS/Xcode)
npm run lint    # Executa o lint configurado para a aplicação
npx expo-doctor # Verifica dependências e configuração Expo
```

`npm run android` e `npm run ios` usam projetos nativos; não são necessários
para abrir a aplicação no Expo Go.

## Configuração dos serviços

O código depende de serviços externos. Antes de executar o projeto com uma
configuração própria, confirma:

1. **Firebase**: configura a aplicação Firebase em `firebase.ts`, ativa
   autenticação por email/palavra-passe e prepara o Cloud Firestore. O ficheiro
   `.firebaserc` identifica o projeto Firebase associado ao repositório.
2. **Google Maps e Routes API**: configura as APIs e as respetivas restrições
   de chave para as plataformas que vais usar. As configurações de mapas e
   percursos estão referenciadas em `app.json` e
   `services/RoutePlannerContext.tsx`.
3. **Cloudinary**: configura o nome da cloud e um upload preset adequado em
   `services/uploadCloudinary.ts`.
4. **Firebase Functions**: inicia sessão com a Firebase CLI e seleciona o
   projeto correto antes de testar ou publicar funções.

O README não contém chaves nem credenciais. Não publiques chaves de API,
ficheiros de assinatura ou credenciais de serviço; restringe as chaves por
plataforma e API e mantém segredos fora do controlo de versões.

## Dados no Firestore

O serviço `services/FirestoreService.ts` centraliza leituras, escritas e
subscrições em tempo real. As coleções principais são:

| Coleção | Conteúdo |
| --- | --- |
| `users` | Perfil, função, estado e dados adicionais do utilizador. As funções usadas são `user`, `moderator` e `admin`. |
| `pontoRecolha` | Ecopontos com localização, resíduos aceites, autor, favoritos e estado de moderação (`pendente`, `aprovado` ou `reprovado`). |
| `reportes` | Problemas reportados pelos utilizadores, descrição, fotografias e, quando disponível, sugestão/confiança da IA. |
| `retomas` | Artigos para doação ou troca, com condição, localização, estado e favoritos. |
| `avaliacoes` | Estado observado, classificação, comentário e autor de uma avaliação de ponto. |
| `rotas` | Registos de percursos concluídos. |

Os ecrãs usam consultas e listeners do Firestore para apresentar alterações sem
recarregar manualmente os dados. As regras de segurança do Firestore devem ser
configuradas no projeto Firebase; a aplicação cliente não substitui essas
regras.

## Cloud Functions

As funções Callable estão em `functions/src/index.ts`:

- `adminSetRole`: altera a função de um utilizador após validar a autorização
  administrativa.
- `adminToggleUserDisabled`: desativa ou reativa uma conta de autenticação,
  revoga tokens e atualiza o respetivo documento no Firestore.

Para instalar dependências e compilar:

```bash
cd functions
npm install
npm run build
```

O Firebase Emulator Suite está configurado em `firebase.json`. Para executar
os emuladores, é necessária a Firebase CLI:

```bash
firebase emulators:start
```

As portas configuradas são Auth `9099`, Functions `5001` e Firestore `8080`.
O cliente liga automaticamente ao emulador de Functions quando é executado em
`localhost`.

Para publicar as funções, compila-as e executa a partir da raiz do projeto:

```bash
npm --prefix functions run build
firebase deploy --only functions
```

## Projeto Android nativo

O diretório `android/` está versionado e é mantido manualmente. Alterações em
`app.json` ou nos plugins Expo não são automaticamente sincronizadas com esse
projeto. Antes de criar builds nativas, verifica e aplica as alterações
necessárias aos ficheiros Android; não regeneres o diretório sem preservar as
personalizações locais.

## Build com EAS

Os perfis de build estão definidos em `eas.json`:

- `development`: build interno com development client.
- `preview`: distribuição interna.
- `production`: build de produção com incremento automático da versão.

Com o EAS CLI instalado e autenticado, por exemplo:

```bash
eas build --platform android --profile development
eas build --platform android --profile production
```

## Atualizar o Expo SDK

Para manter compatibilidade com o Expo Go, a versão do SDK do projeto tem de
ser compatível com a versão do Expo Go instalada. Consulta a
[documentação oficial de atualização do Expo SDK](https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/)
e verifica as notas de lançamento antes de atualizar dependências nativas.
