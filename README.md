# Book Técnico

Editor de books técnicos multicloud (OCI · AWS · Azure · GCP · VMware), com menus customizáveis,
blocos arrastáveis e exportação para **PDF**, **Word** e **HTML**.

## 💻 App local (branch `app-local`)
Esta branch roda o Book Técnico **só nesta máquina**, sem servidor nem container:

1. Instale o **Node.js 22.5 ou mais novo** (https://nodejs.org).
2. Baixe a branch: `https://github.com/xdarkerx/book-tecnico/archive/refs/heads/app-local.zip` e extraia.
3. Dê **duplo clique em `Book-Tecnico.cmd`**. O app abre numa janela própria (Edge em modo app). Uma janela de
   console fica minimizada: feche-a para encerrar o app.

**⬇️ Executável pronto (sem instalar o Node.js):** baixe
[`BookTecnico-app-local.zip`](https://github.com/xdarkerx/book-tecnico/releases/latest/download/BookTecnico-app-local.zip)
(todas as versões em [Releases](https://github.com/xdarkerx/book-tecnico/releases)), extraia e abra o `BookTecnico.exe`.

Para gerar o executável você mesmo: `npm run build:exe` cria `dist/BookTecnico-app-local.zip` com o
`BookTecnico.exe`, o Node.js embutido (`runtime/`) e o app (`app/`). Extraia a pasta e abra o `BookTecnico.exe`: o app
abre numa janela e fica um ícone perto do relógio (**Abrir** / **Sair**). Log: `%APPDATA%\BookTecnicopp.log`.

O que muda em relação ao site:
- **Sem login.** Quem edita é o **usuário do Windows** e a **máquina**.
- **Histórico de edições** (⚙️ Configurações › Aplicativo): quem editou cada book, de qual máquina e quando. Fica
  dentro do banco, então as edições feitas em outra máquina (pelo OneDrive) também aparecem.
- **Banco SQLite num caminho escolhido** (⚙️ Configurações › Aplicativo › Banco de dados): por padrão em
  `%APPDATA%\BookTecnicoook-tecnico.sqlite`. Dá para escolher a pasta (botão **📂 Escolher pasta…** ou os atalhos
  do OneDrive) e **mover o banco atual**, **usar um banco que já está na pasta** (ex.: o que veio de outra máquina) ou
  **começar um banco vazio**. O banco é um arquivo só (sem `-wal`), seguro para o OneDrive sincronizar.
- **Fora do app local:** login e usuários, MongoDB, edição simultânea, backup do servidor, e-mail e book automático,
  logs de requisições e de banco.
- Não abra o mesmo banco em duas máquinas ao mesmo tempo: o OneDrive guarda a última gravação.

## Como rodar

```bash
npm run dev            # http://localhost:5173  (Node 22.5+; SQLite nativo, sem dependências)
npm install            # só para usar o MongoDB fora do container (instala o driver "mongodb")
npm test               # testa a API, login, lixeira, backup, conectores e casos-limite (com respostas simuladas)
npm run build          # gera book-tecnico.html (versão de arquivo único, para abrir sem servidor)
```

### Rodar em container 🐳

```bash
cp .env.example .env              # 1ª vez: defina usuário/senha do MongoDB (e porta, fuso…)
docker compose up -d --build      # ou: npm run docker:up   →  http://localhost:8080 · https://localhost:8443
docker compose logs -f book-tecnico   # npm run docker:logs (só o app)
docker compose down               # npm run docker:down (os dados continuam no volume)
```

O compose sobe dois containers: o app (`node:22-alpine` + drivers) e um **MongoDB 7** já com usuário e senha:
na primeira subida o MongoDB cria o usuário de `MONGO_USER`/`MONGO_PASSWORD` (arquivo `.env`) e o app conecta com
ele sozinho (`MONGO_URL` é montada a partir dessas variáveis). Sem `.env`, valem os padrões do compose — troque a
senha antes de usar em produção. Mudar a senha depois não altera o usuário já criado no volume. Por padrão
(`BOOK_STORAGE=sqlite`) tudo fica num arquivo SQLite no volume `book-data`: books, templates, conexões,
configurações globais e sessões do navegador. Para usar o MongoDB, troque `BOOK_STORAGE` para `mongo` no `.env`
(fica no volume `mongo-data`); vazio, a escolha é feita em ⚙️ Configurações. Se já existir conteúdo antigo em
arquivos (`data/books`, …) e o banco estiver vazio, ele é importado na primeira subida. Para abrir o banco no Compass, descomente a porta `27017` do serviço `mongo`.

O log do MongoDB não aparece no terminal: ele vai para `/data/db/mongod.log` dentro do container
(`docker exec book-tecnico-mongo tail -f /data/db/mongod.log`). Com `BOOK_STORAGE` definido, ⚙️ Configurações
mostra só o armazenamento em uso e se está conectado.

## Instalar, atualizar e remover com um comando (Docker)

O **instalar** baixa o projeto, cria o `.env` a partir do exemplo, sobe o app com o MongoDB e abre o navegador
(no Linux, acesse http://localhost:8080).
O **atualizar** baixa a versão mais nova do GitHub e mantém o `.env` e os dados (books, usuários, MongoDB).
O **remover** apaga containers, volumes (**inclusive os dados do MongoDB**), imagens e arquivos baixados.

### > Windows (PowerShell 5.1)

Requisito: **Docker Desktop** aberto (já traz o `docker compose`). O projeto fica em **Downloads\book-tecnico-main**.

Instalar:

```powershell
$ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; Invoke-WebRequest https://github.com/xdarkerx/book-tecnico/archive/refs/heads/main.zip -OutFile $HOME\Downloads\book-tecnico.zip -UseBasicParsing; Expand-Archive $HOME\Downloads\book-tecnico.zip $HOME\Downloads -Force; Set-Location $HOME\Downloads\book-tecnico-main; if (-not (Test-Path .env)) { Copy-Item .env.example .env }; docker compose up -d --build; if ($LASTEXITCODE) { throw 'docker compose falhou' }; Start-Process http://localhost:8080
```

Atualizar:

```powershell
$ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; Invoke-WebRequest https://github.com/xdarkerx/book-tecnico/archive/refs/heads/main.zip -OutFile $HOME\Downloads\book-tecnico.zip -UseBasicParsing; Expand-Archive $HOME\Downloads\book-tecnico.zip $HOME\Downloads -Force; Set-Location $HOME\Downloads\book-tecnico-main; docker compose up -d --build; if ($LASTEXITCODE) { throw 'docker compose falhou' }
```

Remover:

```powershell
$ErrorActionPreference='Stop'; Set-Location $HOME\Downloads\book-tecnico-main; docker compose down -v --rmi all; if ($LASTEXITCODE) { throw 'docker compose falhou' }; Set-Location $HOME; Remove-Item $HOME\Downloads\book-tecnico-main, $HOME\Downloads\book-tecnico.zip -Recurse -Force; $ErrorActionPreference='Continue'; docker rmi node:22-alpine 2>&1 | Out-Null
```

### > Linux (curl)

Requisitos: **Docker Engine** com o plugin `docker compose`, `curl` e `tar`. O projeto fica em **~/book-tecnico-main**.
Se o seu usuário não estiver no grupo `docker`, rode os comandos `docker` com `sudo`.

Instalar:

```bash
cd ~ && curl -fsSL https://github.com/xdarkerx/book-tecnico/archive/refs/heads/main.tar.gz | tar -xz && cd book-tecnico-main && cp -n .env.example .env && docker compose up -d --build && echo "Book Técnico em http://localhost:8080"
```

Atualizar:

```bash
cd ~ && curl -fsSL https://github.com/xdarkerx/book-tecnico/archive/refs/heads/main.tar.gz | tar -xz && cd book-tecnico-main && docker compose up -d --build
```

Remover:

```bash
cd ~/book-tecnico-main && docker compose down -v --rmi all && cd ~ && rm -rf ~/book-tecnico-main && (docker rmi node:22-alpine >/dev/null 2>&1 || true)
```

### Observações

- **PowerShell 5.1** (o que já vem no Windows): os comandos usam `;` com `$ErrorActionPreference='Stop'` e
  `if ($LASTEXITCODE) { throw … }`, que param no primeiro erro. O `Tls12` e o `-UseBasicParsing` evitam falhas de
  download. O `Stop` continua valendo naquela janela: feche e abra o PowerShell se incomodar.
- **Linux:** o `&&` para no primeiro erro sem fechar o terminal.
- A imagem base do Node (`node:22-alpine`) é removida por último: se ela já não existir, o erro não interrompe o resto.
- O `.env` criado usa a senha de exemplo do MongoDB: para uso real, edite o `.env` antes de subir. Reinstalar não
  sobrescreve um `.env` que já existe.

### Imagem no Docker Hub (publicada pelo GitHub)

O workflow `.github/workflows/docker.yml` monta a imagem completa (com o Chromium do book automático) e publica no
Docker Hub a cada push no `main`, como `<usuário>/book-tecnico:<versão>` e `:latest`. Também dá para rodar na mão em
**Actions › Docker Hub › Run workflow**. Antes, cadastre em **Settings › Secrets and variables › Actions** os secrets
`DOCKERHUB_USERNAME` (usuário) e `DOCKERHUB_TOKEN` (token *Read & Write* de **Account Settings › Personal access
tokens**); sem eles o workflow só avisa e termina.

**Usar a imagem publicada:** baixe só o
[`docker-compose.hub.yml`](docker-compose.hub.yml) e o [`.env.example`](.env.example) (renomeie para `.env` e troque
a senha) numa pasta e rode:

```bash
docker compose -f docker-compose.hub.yml up -d     # http://localhost:8080 · https://localhost:8443
docker compose -f docker-compose.hub.yml pull && docker compose -f docker-compose.hub.yml up -d   # atualizar
```

O padrão é SQLite (no volume `book-data`); para MongoDB, `BOOK_STORAGE=mongo` no `.env`. Só a imagem, sem compose:
`docker run -d -p 8080:8080 -p 8443:8443 -v book-teste:/data xdarkerx/book-tecnico:latest`.

#### Portas e HTTPS (sem proxy reverso)
Dentro do container o app escuta **8080 (HTTP)** e **8443 (HTTPS)**, e o compose publica as mesmas portas na máquina
(mude com `BOOK_PORT` e `BOOK_PORT_HTTPS` no `.env`). Como são portas altas, não precisa de root nem de mudar nada no
host (Podman rootless incluso). Até a 7.24.3 a porta interna era 5173: troque `-p 8080:5173` por `-p 8080:8080`; um
`.env` antigo com `BOOK_PORT=5173` continua funcionando (a 5173 da máquina passa a apontar para a 8080 do container).

- **Certificado próprio:** crie uma pasta com `tls.crt` (certificado + cadeia intermediária, PEM) e `tls.key` (chave,
  PEM, sem senha) e monte em `/certs` (no compose, descomente a linha `/certs`; no `docker run`,
  `-v /caminho/certs:/certs:ro`). Os nomes são os de um Secret TLS do Kubernetes, então ele também pode ser montado
  direto. Outros caminhos: `BOOK_TLS_CERT` e `BOOK_TLS_KEY`.
- **Renovação:** basta trocar os arquivos; o app relê o certificado em até 1 minuto, sem reiniciar.
- **Sem certificado:** o app gera um **autoassinado** (fica no volume, em `/data/tls`) para `localhost`, `127.0.0.1` e
  os nomes de `BOOK_TLS_HOSTNAMES` (ex.: `book.empresa.com,10.0.0.5`). O navegador mostra um aviso; serve para testar.
- **Só HTTPS:** `BOOK_HTTPS_REDIRECT=1` manda quem abrir pelo HTTP para o HTTPS (na porta `BOOK_PORT_HTTPS`). O
  health check do container continua pelo HTTP.
- Atrás de um proxy reverso/balanceador que já faz o TLS, aponte-o para a 8080 e use `BOOK_TRUST_PROXY=1`.
- Depois de subir, preencha o **endereço público** (ex.: `https://book.empresa.com:8443`) nas configurações de login,
  para os links de convite e de redefinição de senha.

## Como a página e os dados são organizados

A página é dividida em partes, na pasta `html/`:

| Arquivo | Conteúdo |
|---|---|
| `index.html` | esqueleto da página, só com os marcadores `<!-- @include html/… -->` |
| `html/head.html` | fontes e folhas de estilo |
| `html/menu.html` | barra lateral (capa, menus e seções, "Novo menu") |
| `html/header.html` | barra superior (título, status, sessão, dados de cloud, arquivo, exportar ▾ com pré-visualização) |
| `html/editor.html` | área de edição |
| `html/palette.html` | paleta de blocos e atalhos de dados de cloud |
| `html/preview.html` | pré-visualização e área de impressão |
| `html/settings.html` | ⚙️ Configurações (menus padrão dos novos books, comparativo, armazenamento) |
| `html/layers.html` | modais, avisos e seletores de arquivo |
| `html/scripts.html` | scripts do app, na ordem de carregamento |

Como a página é montada em cada forma de abrir:
- **`npm run dev`:** o servidor junta as partes antes de enviar a página.
- **Outro servidor** (ex.: Live Server): `js/core/include.js` busca as partes no navegador.
- **Duplo-clique:** abra `book-tecnico.html`, que já vem montado. O navegador não lê as partes via `file://`.
  Depois de editar algo em `html/`, rode `npm run build` para regenerar esse arquivo.

Com `npm run dev` (ou o container), o book aberto e a tela atual ficam no **cookie** e na URL, e o conteúdo fica
no servidor, em um dos dois bancos (escolha em **⚙️ Configurações › Onde salvar os books**):
- **SQLite** (padrão): um arquivo só, `data/book-tecnico.sqlite`, com o SQLite nativo do Node (sem dependências).
  Backup = copiar o arquivo.
- **MongoDB**: coleções `books`, `templates`, `connections`, `settings` e `sessions` no banco `MONGO_DB`
  (padrão `book_tecnico`), em `MONGO_URL` (padrão `mongodb://127.0.0.1:27017`). O endereço e o banco também podem
  ser definidos na tela, com o botão **🔌 Testar conexão** (as variáveis de ambiente têm prioridade; a senha nunca
  volta ao navegador e `data/settings.json` é gravado com permissão 600).

**Versões antigas (arquivos em `data/books/…`):** na primeira inicialização, books, templates, conexões e sessões
são importados para o banco ativo, se ele estiver vazio. Os arquivos não são apagados (ficam como backup), e
`BOOK_STORAGE=file` / `"storage": "file"` passam a valer como `sqlite`.

**Sessões do navegador:** além do cookie, cada navegador tem um identificador (cookie `bt_sid`) e a sessão (book
aberto, tela e URL) é gravada no armazenamento ativo. Se o cookie do book se perder, a sessão volta do servidor.

A troca pode copiar books, templates, conexões e sessões para o outro banco (nos dois sentidos).
Variáveis opcionais: `PORT=5173` (no Docker, 8080), `BOOK_HTTPS_PORT` (liga o HTTPS; no Docker, 8443) com `BOOK_TLS_CERT`/`BOOK_TLS_KEY`/`BOOK_TLS_HOSTNAMES`/`BOOK_HTTPS_REDIRECT` (veja *Portas e HTTPS*), `HOST=0.0.0.0` (libera acesso pela rede), `BOOK_DATA_DIR=/caminho/dos/dados`,
`BOOK_STORAGE=sqlite|mongo` (fixa o banco), `BOOK_TRUST_PROXY=1` (só atrás de um proxy reverso: usa o IP do cabeçalho `X-Forwarded-For` nos logs e no bloqueio de força bruta), `BOOK_DB_FILE` (caminho do SQLite), `MONGO_URL`, `MONGO_DB` e `BOOK_ALLOWED_HOSTS=book.empresa.com` (sem login e só nesta máquina, a API só responde a `localhost` e `127.0.0.1`; use para liberar outro nome, ex.: proxy na mesma máquina).

Abrir o `book-tecnico.html` direto (duplo-clique) também funciona, mas os books ficam só naquele navegador e as
conexões de cloud ficam indisponíveis.

### Navegação e URL
**Clientes › Ano › Books › Editor**, e cada tela tem seu endereço:

| URL | Tela |
|---|---|
| `/` | lista de clientes |
| `/?cliente=acme&ano=2026` | books do cliente no ano |
| `/?cliente=acme&ano=2026&mes=11&area=infracloud` | editor do book |
| `…&secao=<id>` | seção aberta no editor |

**Excluir:** na lista de clientes, passe o mouse no card e use 🗑 (ou **🗑 Excluir cliente** na página do cliente)
para remover o cliente com **todos os anos, books e conexões**. Na página do cliente, **🗑 Excluir 2026** remove
todos os books daquele ano. Há sempre uma confirmação, e o que é excluído vai para a **lixeira**: um administrador
restaura em ⚙️ › Dados › Lixeira por até 30 dias (veja "Lixeira" abaixo). Sem servidor (`book-tecnico.html`), a exclusão é definitiva.

O link pode ser compartilhado ou salvo nos favoritos. Recarregar a página volta exatamente ao mesmo lugar: a URL,
o cookie `bt_book`/`bt_route` e o arquivo no servidor guardam tudo. O botão Voltar do navegador também funciona.
Um link para um book que ainda não existe abre a criação já preenchida.

### Criar um book
Em **＋ Novo book**, escolha cliente, ano, mês (vem o **mês anterior**: em dezembro, novembro), time e o **template**:
- **InfraCloud:** completo, com todas as clouds (servidores, rede, segurança, storage, backup) e operações.
- **Network:** topologia, conectividade, VCN/VPC/VNet, subnets, segurança de rede, LB, DNS e firewall.
- **Backup:** indicadores, política, jobs, falhas, cobertura por cloud, testes de restore e retenção.
- **Em branco**, ou **templates personalizados** criados em *Arquivo › Salvar como template*. Para excluir um template
  personalizado, use o 🗑 no cartão dele (em *Novo book*): ele vai para a lixeira e o administrador pode restaurar.

Também dá para copiar outro book do cliente (só estrutura e textos, ou tudo), criar a partir de um ZIP ou
usar ⧉ na lista para gerar o próximo mês.

**Capa:** o **Time** vem do que foi escolhido ao criar o book e a **Área técnica** vem como **MSP**. Os dois podem ser
trocados em *Capa & Cliente*. Na capa saem em dois campos, **Área técnica** e depois **Time**. Se um for apagado,
aparece só o outro.

O **logo do cliente** aparece com no máximo 200 × 64 pixels, sem fundo e com os cantos levemente arredondados. Dá para
**enviar o arquivo** ou **colar o link da imagem** (PNG, JPG, GIF, WEBP ou SVG, até 2 MB, em endereço público). A imagem é
baixada e fica guardada no book: continua saindo em PDF, Word e apresentação mesmo se o link sair do ar.

O **rodapé de governança** já vem preenchido nos books novos (e nas cópias de um book que não tinha nada nele) com o padrão
de *Configurações › Indicadores e capa*. Em books antigos, **Preencher com o padrão** completa os campos vazios; **Limpar**
tira o rodapé do book.

**Textos breves:** a sincronização e o ZIP escrevem um texto curto, com os números da seção, para o técnico detalhar.
Só entram onde não há nada escrito na seção e no menu. Se já houver texto, a opção aparece desativada na revisão.
Texto escrito pela equipe nunca é trocado, e texto apagado não volta sozinho. Também dá para gerar em
*Capa & Cliente › 📝 Gerar textos breves* (olha só a seção), ou desligar na revisão do ZIP.

**Indicadores somados de uma planilha:** em cada indicador, **∑ Somar planilha** escolhe a planilha, a coluna para somar
(ou contar linhas), a coluna do texto e as linhas. Com duas ou mais linhas, o texto fica "Subnets/VNets" e pode ser
editado. O número acompanha a planilha, também depois de sincronizar. Os indicadores do Baseline já vêm ligados assim,
e os que o técnico montou não são trocados. *Digitar o valor à mão* desfaz a ligação.

**Baseline Geral:** é a soma de todas as clouds e do on-premises. Sincronizar (ou subir um ZIP) troca só as linhas
daquele ambiente; as dos outros ficam. Sem arquivo de baseline no ZIP, as planilhas importadas são contadas.

### Dados de cloud direto das APIs (sem ZIP)
1. No editor, clique em **👤 Cliente › 🔑 Conexões** (ou, na página do cliente, **🧰 Mais › ⚙️ Configurações do cliente › 🔑 Conexões**) e configure OCI, AWS, Azure e/ou GCP. Depois use **⚡ Testar conexão**.
   As conexões aparecem como um **catálogo** (no estilo de um marketplace): um cartão por solução,
   com o logotipo da solução, o fabricante, o que ela traz para o book e a situação
   (✓ Conectado / Não configurado), em grade de 4 por linha (3 em telas menores), com **🔎 pesquisa** no topo (ex.: "firewall",
   "backup", "aws", "fortinet") e os filtros de categoria ao lado: **Todas, Cloud, On-premises, Network, Backup,
   Monitoramento, Infosec e M365 / Workspace**. Em **Todas**, os cartões aparecem juntos em ordem de nome; ao clicar numa
   categoria, só as conexões dela (a pesquisa vale dentro da categoria escolhida).
   Clique no cartão para ver só os campos daquela conexão; **← Todas as conexões** volta ao catálogo.
   Cada solução aparece com o **logotipo oficial** do fabricante (também na lista de fontes da sincronização), num
   quadro branco. Os ícones são fixos (ninguém troca). Soluções sem logotipo livre para uso (Commvault, CrowdStrike,
   Sophos, Tenable, Wazuh, Zabbix e o SNMP) têm um ícone desenhado na cor do fabricante.
   Os logotipos vêm dos pacotes públicos *gilbarbara/logos* (CC0), *Simple Icons* (CC0) e *devicon* (MIT) — gerados por
   `tools/gen-brand-logos.js` em `js/data/brand-logos.js`. As marcas pertencem aos fabricantes e aparecem só para
   identificar cada integração.
2. No editor, use **📥 Importar › 🔄 Sincronizar**, escolha as clouds e o que buscar
   (servidores, storage, redes, backup, baseline, Geral, Security Score). Com muitas conexões, a caixa **🔎 Pesquisar fonte**
   filtra a lista e marca/desmarca só as encontradas. Na tela de revisão, confira o destino e escolha
   as linhas antes de aplicar: a revisão também tem **pesquisa** (selecionar / desmarcar só os encontrados) e o
   **⏱ Resumo da busca**, com o tempo, o número de itens e de linhas e os erros de cada conexão — útil para
   diagnosticar clientes grandes.

**Quais recursos:**
- **Servidores, storage e redes:** escolha **Todos os recursos** ou **Só os criados no mês** do book (pela coluna
  "Criado em"). Recursos que a API não informa a data de criação ficam de fora nesse modo, e a tela avisa. Exemplo: as
  redes (VPC) da AWS.
- **Auto scaling e clusters:** VMs de Auto Scaling (AWS), instance pool (OCI), scale set (Azure) e grupo gerenciado
  (GCP), e os nós de Kubernetes (EKS, OKE, AKS, GKE), mudam o tempo todo. Por padrão elas saem da lista de servidores e
  do painel de VMs e entram na tabela **Auto scaling e clusters** da seção Servidores, com uma linha por grupo/cluster
  (VMs, ligadas, tamanhos, SO e local). Na tela de sincronizar dá para escolher **Listar junto com as VMs**. Na Azure,
  as instâncias de scale set "Uniform" (o padrão dos node pools do AKS) também entram, com o nome do cluster.
- **Abrangência:** a busca cobre todos os compartimentos (OCI), grupos de recursos (Azure) e projetos (GCP).
- **Regiões da OCI:** com o campo **Regiões** da conexão vazio, ele busca em todas as regiões assinadas da tenancy.
- **Backup:** traz sempre só o do mês do book, na seção **Backup** de cada cloud (Item, Situação, Ferramenta,
  Frequência, Retenção, Teste Restore, Criado em). A origem em cada cloud:
  - **OCI:** backups de boot volume e block volume;
  - **AWS:** snapshots EBS, incluindo os do AWS Backup e do DLM; as políticas são os planos do AWS Backup e as políticas
    do DLM (sem permissão `backup:ListBackupPlans` / `dlm:GetLifecyclePolicies`, a sincronização avisa);
  - **Azure:** jobs e políticas dos cofres do Azure Backup e o backup automático de cada banco do **Azure SQL**
    (retenção point-in-time e de longo prazo);
  - **GCP:** snapshots de disco.

**Importação padrão (por usuário):** em ⚙️ Configurações › Usuário › **📥 Importação padrão** você define o que já vem
marcado em todos os books. Dá para mudar em cada importação.
- **Zabbix:** severidades (ex.: só Desastre e Alta) e se entram servidores sem alerta.
- **Segurança:** riscos das recomendações e alertas (ex.: só Crítica e Alta).
- **Servidores, storage e redes:** todos os recursos ou só os criados no mês.
- **Auto scaling e clusters:** separar (resumo por grupo) ou listar junto com as VMs.
- **Como os dados entram no book:** indicadores (KPIs), gráficos de distribuição, nota com a origem dos dados (fonte) e
  textos breves. Cada importação guarda o que foi usado na revisão, para a próxima já vir igual; dá para mudar aqui.

Com login, os padrões ficam no seu usuário e valem em qualquer computador. Sem login, ficam no navegador.

**Várias contas no mesmo provedor (ex.: AWS PRD e HML):** em cada aba de **🔑 Conexões**, use **＋ Adicionar conta**,
dê um nome a ela em **Nome da conta** (ex.: `PRD`, `HML`) e preencha as credenciais. **🗑 Remover conta** apaga a conta
selecionada (ao salvar). Quando o provedor tem mais de uma conta ativa, a sincronização lista cada conta separadamente
e o book ganha um menu por conta (ex.: "AWS · PRD" e "AWS · HML"), também listados em "Ambientes" na capa.

| Cloud | Credencial | Permissão (somente leitura) |
|---|---|---|
| OCI | `~/.oci/config` do servidor, API key (tenancy, user, fingerprint, chave) **ou** a sua conta (login Oracle, no app local) | `inspect all-resources`, `read instances/volumes/virtual-network-family/buckets` |
| AWS | profile de `~/.aws/credentials`, Access Key **ou** a sua conta (IAM Identity Center) | `ReadOnlyAccess` (ou `ec2:Describe*`, `s3:ListAllMyBuckets`) |
| Azure | service principal (tenant, client id, secret) **ou** a sua conta Microsoft | role **Reader** nas assinaturas |
| GCP | JSON de conta de serviço | `roles/viewer` |

#### Geral (tenant) e Cloud Security Score
Na sincronização, marque **🏷️ Geral (tenant)** e/ou **🛡️ Security Score**.

**Geral** é a primeira seção do menu de cada cloud (acima de Servidores, Networking, Segurança…). Ela traz a planilha
**Tenant**, com as colunas no formato daquela cloud:

| Cloud | Colunas de Geral › Tenant |
|---|---|
| OCI | Tenancy, OCID, Região principal, Regiões assinadas, Descrição |
| AWS | Conta, Account ID, Alias, ARN, Regiões |
| Azure | Tenant, Tenant ID, Assinatura, Subscription ID, Estado (uma linha por assinatura) |
| GCP | Projeto, Project ID, Número, Organização / Pasta |

O bloco **Cloud Security Score** fica na **Segurança** de cada cloud ou conta. Ele tem três partes: a **pontuação**,
as **recomendações** e os **alertas**, com as colunas no formato de cada cloud:

| Cloud | Pontuação | Recomendações | Alertas | Permissão extra |
|---|---|---|---|---|
| OCI | Cloud Guard (0–100) e o risk score | recomendações do Cloud Guard (risco, problemas, compartimento) | problemas abertos do Cloud Guard | `read cloud-guard-family` |
| AWS | Security Hub: % de controles aprovados por região | controles reprovados (controle, título, severidade, recursos reprovados) | findings críticos e altos de outros serviços (GuardDuty, Inspector…) | `securityhub:GetFindings`, `iam:ListAccountAliases` |
| Azure | Defender for Cloud Secure Score por assinatura | recomendações não íntegras (severidade, recursos afetados) | alertas de segurança ativos | Reader ou Security Reader |
| GCP | sem pontuação nativa (à mão ou pelo ZIP) | achados do **Security Command Center** (configuração e vulnerabilidade, agrupados) | ameaças ativas do Security Command Center | `roles/securitycenter.findingsViewer` |

O bloco também está na paleta. No editor, o seletor **Formato de recomendações e alertas** define as colunas
(OCI, AWS, Azure, GCP ou Genérico), e as linhas podem ser editadas à mão. Cada pontuação mostra o percentual e uma
barra colorida em 4 níveis: **Bad** (abaixo de 60), **Fair** (60–79), **Good** (80–89) e **Excellent** (90 ou mais).
Cada pontuação tem também os campos **Descrição** (ex.: Excelente) e **Risk score** (ex.: 2186), mostrados separados no
cartão e no Word; a sincronização da OCI preenche os dois (books antigos com "Excelente · risk score 2186" são separados sozinhos).
No book, a severidade aparece como etiqueta colorida.
Sincronizar de novo atualiza o bloco, sem duplicar.

**Escolher os riscos ao importar:** na tela de revisão da sincronização (e do ZIP), a opção **🛡️ Segurança — riscos a
importar** mostra quantas recomendações e alertas há de cada risco (Crítica, Alta, Média, Baixa, Informativa). Só os
riscos marcados entram no book. A tela mostra o total, por exemplo "Entram 6 de 12 recomendações/alertas". Ela começa
com o seu padrão (Importação padrão). Itens sem risco informado sempre entram.

**Mostrar no book** (no editor do bloco):
- **💡 Recomendações** e **🚨 Problemas / alertas:** ligue ou desligue cada parte. Quando desligada, a parte some do
  book, mas os dados continuam no bloco.
- **↔️ Comparativo com o mês passado**: cada pontuação mostra a de um mês anterior e a variação, por exemplo
  "out/26: 82% · ▲ +7 pts". A pontuação vem dos **books dos meses anteriores** do mesmo cliente e área e é buscada
  sozinha ao sincronizar e ao abrir o bloco. Por padrão compara com o **mês anterior mais recente** que tiver
  pontuação; no editor dá para escolher outro mês. Sem nenhum mês anterior, o comparativo fica desligado.
- **📈 Gráfico de evolução** (desligado por padrão): linha com a pontuação dos últimos meses que tiverem book.

Se a sincronização trouxer as recomendações mas não a pontuação, a tela avisa o motivo (ex.: o Cloud Guard ainda não
calculou a pontuação da tenancy). O resto entra normalmente.

#### O que cada cloud traz (mesmos recursos em todas)

| Recurso | OCI | AWS | Azure | GCP |
|---|---|---|---|---|
| Onde busca (com o campo vazio na conexão) | todas as regiões assinadas e todos os compartimentos | todas as regiões habilitadas na conta | todas as assinaturas visíveis e grupos de recursos | todos os projetos acessíveis |
| Geral (tenant) | tenancy, OCID, regiões | conta, alias, ARN, regiões | tenant e assinaturas | projetos |
| Servidores (SO pelo nome da imagem) | ✅ | ✅ (descrição da AMI) | ✅ | ✅ |
| Storage com tamanho | volumes e buckets | EBS e S3 (CloudWatch) | discos e storage accounts (Azure Monitor) | discos e buckets (Cloud Monitoring) |
| Redes com CIDR | ✅ | ✅ | ✅ | ✅ |
| "Só os criados no mês" | ✅ | ✅ (menos VPC: a AWS não informa a data) | ✅ (menos VNet) | ✅ |
| Backups feitos no mês | backups de boot/block volume | jobs do AWS Backup e snapshots EBS | jobs do Azure Backup | snapshots |
| Políticas de backup | políticas de volume | planos do AWS Backup e DLM | políticas dos cofres | agendamentos de snapshot |
| Segurança | Cloud Guard (pontuação, recomendações, problemas) | Security Hub (pontuação, controles reprovados, findings) | Defender (Secure Score, recomendações, alertas) | Security Command Center (achados e ameaças; sem pontuação nativa) |
| Vulnerabilidades (CVEs), opcional | Vulnerability Scanning (`read vss-family`) | Amazon Inspector (`inspector2:ListFindings`) | Defender for Cloud / Defender for Servers (Reader) | Security Command Center (`findingsViewer`) |

Na OCI, o SO vem da imagem da VM; se ela foi apagada ou a VM nasceu de um boot volume, o app olha a imagem do boot volume e a
licença do Windows. Quando nem assim dá para saber, escreva o SO na planilha: ele continua lá na próxima sincronização. Nos
gráficos feitos de uma planilha, o que está em branco entra em **Outros**.

#### VMware vCenter (menu On-Premises)
Em **Conexões › 🖥️ VMware** informe a URL do vCenter, um usuário com a função **Somente leitura** e a senha (marque
"Aceitar certificado autoassinado" se o vCenter usar o certificado padrão). Opcional: só alguns clusters. A sincronização
preenche o menu **On-Premises** do book ("VMware / On-Prem"; se o book tiver um menu "On-Prem"/"On-Premise" feito à mão,
usa esse):

| Seção | O que vem do vCenter |
|---|---|
| Servidores | VMs com IP e SO (pelo VMware Tools; sem ele, o SO da configuração), estado, CPU, memória, datacenter, cluster e host |
| Storage | Datastores com capacidade e uso |
| Networking | Port groups (padrão, distribuído e NSX) |
| Geral | vCenter, versão, datacenters, clusters, hosts ESXi e VMs |
| Baseline | Contagem de datacenters, clusters, hosts e VMs |

Funciona com a API nova (vSphere 7.0 U2 ou mais novo) e a antiga (6.5, 6.7 e 7.0 até o U1): o app testa o inventário e escolhe sozinho.
**vCenter 5.5 e 6.0** (sem API REST) usam a API SOAP (`/sdk`), que existe em todas as versões. O endereço pode ser só o IP ou o nome
(o https:// entra sozinho).

Além do inventário, pela API SOAP:

| Seção | O que vem |
|---|---|
| Networking › Topologia | Switches distribuídos (vDS) e vSwitches padrão como hubs; port groups com VLAN, quantas VMs e em quantos hosts |
| Segurança (opção "Security Score" da sincronização) | Versão do vCenter e do ESXi com o fim do suporte da VMware, hosts desconectados ou em manutenção, lockdown mode, VMware Tools (sem Tools, desatualizado, parado), snapshots com mais de 7/30 dias, datastores com menos de 15% livre e os alarmes disparados no vCenter |
| Backup | Agendamento (política) e execuções do backup do próprio vCenter (VCSA) no mês, e os snapshots de VM feitos no mês |

Sem acesso à API SOAP, a sincronização segue com o inventário e avisa o que não veio. Backup, Security Score e CVEs não vêm
do vCenter (ficam de fora sem erro).

#### Oracle VM 3.x (OVM Manager) — também no menu On-Premises
Em **Conexões › 🟥 Oracle VM** informe a URL do OVM Manager (a porta 7002 entra sozinha), usuário e senha. Opcional: só
alguns server pools. Vai para o mesmo menu **On-Premises** do book (o do VMware, se existir; sem ele, cria
"On-Premises (Oracle VM)"): **Servidores** (VMs com SO, estado, CPU, memória, server pool e servidor OVS; o IP só quando o
guest reporta ao OVM), **Storage** (repositórios), **Networking**, **Geral** (versão, server pools, servidores e VMs) e
**Baseline**. Com vCenter e Oracle VM no mesmo cliente, cada um vira uma tabela na mesma seção.

#### Proxmox VE, Microsoft Hyper-V e Kubernetes — também no menu On-Premises
Funcionam como o Oracle VM (mesmo menu **On-Premises**; sem ele, cria "On-Premises (Proxmox)", etc.):

| Conexão | Como ligar | O que traz |
|---|---|---|
| **Proxmox VE** | URL (porta 8006) e um **API token** (`usuario@pve!nome` + segredo) de um usuário com a função `PVEAuditor` em `/` | VMs e contêineres LXC (sem templates) com IP pelo *QEMU guest agent*, SO, CPU, memória e nó; storages; bridges; cluster e quórum. |
| **Microsoft Hyper-V** | Um ou mais hosts, conta **local** dos grupos *Hyper-V Administrators* e *Remote Management Users*, **WinRM por HTTPS** (5986) com autenticação básica (`winrm quickconfig -transport:https` e `Set-Item WSMan:\localhost\Service\Auth\Basic $true`) | VMs com estado, CPU e memória (configuração atual, sem os snapshots) e IP informado pelo convidado; volumes dos hosts (CSV incluídos); switches virtuais. Um host que não responde vira aviso e os outros entram. |
| **Kubernetes** | URL da API (6443) e o token de uma **ServiceAccount** com o ClusterRole `view` (`kubectl create token …`); opcional: só alguns namespaces | Nós como servidores (papel, IP, SO, CPU, memória, pods), PersistentVolumes, Services, namespaces e workloads no Baseline, e no Geral os **pods com problema** (CrashLoop, ImagePull, Pending) e deployments incompletos. |

#### Zabbix e GLPI (monitoramento e chamados)
Configure-os nas mesmas **Conexões** do cliente. A sincronização usa o **período do book** (do primeiro ao
último dia do mês), que pode ser ajustado.

| Fonte | Preenche |
|---|---|
| **Zabbix** (URL, API token ou usuário/senha, host groups) | **Capacidade:** relatório igual ao book original, com indicadores, resumo executivo, top 5 hosts com mais alertas (CPU/MEM/DISCO), top CPU, top memória, filesystems em alerta, gráfico de alertas por dia e de severidade. **Monitoramento:** hosts com CPU/memória médias, maior disco e alertas. **Servidores — Recomendações:** onde aumentar **CPU, RAM ou disco**, com prioridade. |
| **GLPI** (URL, App-Token, token de usuário — ou **sessão do navegador**, abaixo) | **Incidentes:** indicadores (chamados, incidentes, requisições, resolvidos, em aberto, backlog, tempo médio), gráficos por status, categoria e dia, e a planilha de chamados |

**GLPI com login no navegador (sem token, para SSO/MFA ou API desligada):** em 🔑 Conexões › GLPI, escolha
**🌐 Login no navegador (SSO/MFA)** e informe a URL.

- **No app local (.exe): 🔐 Entrar no GLPI.** Abre uma janela só do GLPI (Edge, ou Chrome se não houver Edge), com um
  perfil próprio do Book Técnico. Entre normalmente (SSO, MFA…). Quando a página logada aparece, o Book Técnico exporta
  os chamados dos últimos 13 meses (e os ainda abertos) pela busca de chamados do GLPI, **guarda a sessão (cookies do
  domínio do GLPI) no servidor** e fecha a janela. As próximas sincronizações e o book automático exportam de novo com
  essa sessão; quando ela expira, a sincronização usa a última entrega com um aviso e é só clicar em **Entrar no GLPI de
  novo** (o perfil da janela é mantido, então o SSO costuma lembrar a conta). **Esquecer sessão** apaga a sessão e o
  perfil da janela. A sessão nunca vai para o navegador do Book Técnico nem para os backups; a janela usa a porta de
  depuração do navegador só no 127.0.0.1 e só enquanto está aberta (`server/cloud/glpi-login.js`).
- **No servidor (Podman): colar o cookie da sessão (como no glpi2people).** Abra o GLPI logado no seu navegador,
  aperte F12 › **Rede**, recarregue, clique na primeira requisição do GLPI e copie o valor inteiro de **Cookie** em
  *Cabeçalhos de solicitação*. Cole em **🍪 Sessão do GLPI (cookie)** e clique em **Usar esta sessão**: o Book Técnico
  testa exportando os chamados e, se der certo, guarda a sessão no servidor (fora dos backups, nunca volta ao
  navegador). As sincronizações usam essa sessão até o GLPI encerrá-la; aí aparece o aviso e é só colar de novo.
  No app local essa opção também existe, em *Outra forma: colar o cookie da sessão*.
- **Alternativa: o favorito.** Clique em **Salvar e continuar**, arraste o botão
  **📥 Book Técnico ← GLPI** para a barra de favoritos, entre no GLPI em outra aba e clique no favorito: ele exporta os
  chamados com a sessão daquela aba e abre uma janelinha do Book Técnico que grava os dados no servidor. O cookie e a
  senha do GLPI não saem do navegador; a janelinha só aceita dados vindos do endereço do GLPI da conexão e grava com o
  seu login do Book Técnico. A sincronização usa a **última entrega**: clique no favorito antes de sincronizar o mês.

Se o seu perfil do GLPI não puder exportar a busca de chamados, aparece o erro com as colunas recebidas.
Para testar a janela fora do app local: `BOOK_GLPI_WINDOW=1` (e `BOOK_BROWSER=<caminho do navegador>` se precisar).

Na sincronização do Zabbix dá para escolher as **severidades** que entram (Desastre, Alta, Média, Atenção,
Informação, Não classificado). Também dá para **incluir ou não os servidores sem nenhum alerta** no período (planilha de Monitoramento).
No bloco **Relatório de capacidade**, em **Hosts exibidos**, escolha quais hosts aparecem no book. Hosts **sem média no período**
(pararam de coletar e só têm a última coleta) ficam fora das listas de CPU e memória e também desta escolha, a não ser que você ligue *Listar hosts sem média*. A escolha
tem **pesquisa**: com um texto digitado, *Todos* e *Nenhum* valem só para os hosts encontrados.
As escolhas continuam valendo nas próximas sincronizações.
As **recomendações** só aparecem para servidores com alerta no período: se o cliente pediu para não alertar um
servidor, ele não entra, mesmo com uso alto.

Os limites que geram recomendações (padrão CPU 80%, memória 80%, disco 85%) são configuráveis. A classificação
dos triggers é a mesma do book original: falha de coleta, swap, latência de I/O, serviços parados e jobs de
backup não contam como consumo. Sincronizar de novo **atualiza** os blocos, sem duplicar.

**SLA do GLPI:** quando os chamados têm **Tempo para solução** (SLA do GLPI), a planilha ganha as colunas **Prazo (SLA)** e
**SLA** (No prazo / Estourado) e os indicadores **No prazo (SLA)** e **1ª resposta (h)** (tempo médio até o chamado ser
atendido). Para chamados sem SLA dá para definir um **prazo padrão em horas** (Configurações › Importação padrão ou
Padrões da equipe; 0 = só o SLA do GLPI).

**Período sem dados:** quando o Zabbix, o GLPI, o Veeam ou o Commvault não trazem nada no período, o book recebe um
destaque "**Nenhum chamado / alerta / execução no período (datas). A coleta foi feita normalmente em …**" em vez de
gráficos vazios — fica claro que não houve ocorrência, e não que a coleta falhou. Dá para desligar nos padrões.

#### Firewalls (FortiGate, pfSense, Sophos e Meraki) — menu Network
| Conexão | O que traz |
|---|---|
| **FortiGate** (URL, token de um *REST API Admin* somente leitura, VDOM opcional) | Painel do firewall (modelo, versão, CPU, memória, sessões), interfaces/VLANs com IP e status, túneis IPsec, regras com contador de acessos, licenças (FortiCare/FortiGuard) e firmware disponível. Lembre de liberar o IP do servidor em *Trusted hosts*. |
| **pfSense** (URL, chave do pacote REST API v2 — ou usuário/senha; a v1 é usada automaticamente) | Painel, interfaces, gateways (perda/latência), IPsec e OpenVPN e as regras. |
| **Sophos Firewall** (URL na porta 4444, usuário/senha da API XML; ligue a API em *Backup & firmware › API* e libere o IP do servidor) | Interfaces e VLANs, regras de firewall (ação, zonas, redes, serviços, log) e túneis IPsec. |
| **Cisco Meraki** (chave da API do Dashboard; opcional: ID da organização e filtro de redes) | Equipamentos online/offline/com alerta, uplinks WAN dos MX, AutoVPN e VPN de terceiros, regras L3 dos MX e o vencimento do licenciamento. |

Os dois entram no menu **Network** (criado se o book não tiver): Firewall (painel), Endereçamento IP, VPN, Regras de
firewall, Licenças e Links. Vários firewalls do mesmo cliente dividem as mesmas seções, com uma tabela por equipamento.
Os **pontos de atenção** (regra "qualquer → qualquer", regras sem uso ou sem log, VPN fora do ar, licença vencendo,
firmware desatualizado, link com falha) vão para Operações, com ação sugerida e prioridade.

#### Backup (Veeam, Veeam ONE, Commvault e Azure Recovery Services) — menu Backup
| Conexão | O que traz |
|---|---|
| **Veeam Backup & Replication** (URL do REST, porta 9419, usuário/senha) | Jobs com o último resultado, sessões do período (sucesso, aviso, falha por dia), repositórios com uso e status. |
| **Commvault** (URL do Command Center/WebConsole, usuário/senha) | Jobs de backup do período por cliente/subclient, storage pools com capacidade e uso. |
| **Veeam ONE** (URL do REST, porta 1239, usuário do grupo *Veeam ONE Read-Only Users*) | **Alarmes** ativos e do período (seção *Alarmes de backup* em Operações e nos pontos de atenção) e, quando a versão expõe, jobs e repositórios dos VBR monitorados. |
| **Azure Recovery Services** (App Registration com a role `Backup Reader`; opcional: assinaturas e filtro de cofres) | Itens protegidos de cada cofre (último backup e saúde), jobs de backup do período, replicação do **Site Recovery** (crítica/aviso viram ponto de atenção) e o uso de cada cofre. |

Gera indicadores (taxa de sucesso, jobs com falha, volume protegido), gráfico por dia, as planilhas de **Status dos
backups** e **Consumo** (repositórios) e as **Falhas de backup** em Operações. Usa o mesmo período do Zabbix/GLPI.

#### Microsoft Secure Score e Microsoft Entra ID
Conexões próprias, para quem não quer dar ao book o acesso completo do Microsoft 365 (os dados vão para a
**Segurança** do mesmo menu Microsoft 365):
- **Secure Score:** App Registration com `SecurityEvents.Read.All` → bloco Microsoft Secure Score (pontuação, histórico e
  ações recomendadas).
- **Entra ID:** `User.Read.All`, `Directory.Read.All`, `AuditLog.Read.All` e `UserAuthenticationMethod.Read.All`
  (+ `IdentityRiskyUser.Read.All` com Entra ID P2) → indicadores, **contas sem MFA**, **contas sem login há N dias**
  (padrão 90; exige Entra ID P1), **convidados**, administradores e **usuários em risco**. Os achados vão para uma tabela
  própria de **Melhorias** ("Melhorias de segurança — Entra ID"), sem apagar a do Microsoft 365.

#### 🔌 API genérica (qualquer REST / JSON / CSV)
Para sistemas que não têm conector próprio (CMDB, inventário interno, ferramenta de monitoramento etc.). Na conexão
**API genérica** você informa:
- **URL** e **método** (GET ou POST, com **corpo** opcional). Na URL e no corpo valem `{from}` e `{to}` (datas do
  período, AAAA-MM-DD), `{ano}` e `{mes}`.
- **Autenticação:** nenhuma, usuário/senha (Basic), Bearer token ou a chave num cabeçalho (ex.: `X-Api-Key`), além de
  **outros cabeçalhos** (um por linha, `Nome: valor`). Senha e token ficam só no servidor, mascarados como nas outras conexões.
- **Onde está a lista** na resposta (ex.: `result.rows`; vazio = detecta `data`, `items`, `value`, `results`…) e, se a
  API pagina, o **link da próxima página** (ex.: `meta.next`, até 50 páginas). Uma resposta CSV também é aceita.
- **Para onde vai no book:** Servidores, Storage ou Redes (On-Premises, com os indicadores e gráficos de sempre),
  Vulnerabilidades (Operações) ou uma **planilha livre**, no **menu** e na **seção** que você escolher (o menu é criado se
  não existir).
- **Mapeamento** — qual campo da API vira qual coluna do book, uma linha por coluna:

```
# linhas começando com # são comentários
Name             = hostname
# lista vira "10.0.0.1, 10.0.0.2"
IP Address       = net.ips
# modelo juntando vários campos
Operating System = {os.name} {os.ver}
# um campo de cada item da lista
Tags             = tags[*].nome
Primeiro IP      = net.ips[0]
# texto fixo
Origem           = "CMDB"
```

Ao escolher o destino, o mapeamento já vem com as colunas que o book espera (é só completar o lado direito).
**⚡ Testar conexão** mostra os campos do 1º item e como ele fica com o mapeamento; o botão **↓ Pôr esses campos no
mapeamento** acrescenta os campos ainda não usados. Mapeamento vazio = todos os campos, com o nome da API.

Por segurança, a API genérica não chama os endereços de metadados das clouds (ex.: `169.254.169.254`), nem
direto nem por redirecionamento; a próxima página só é seguida no mesmo servidor, e a chave não vai para outro
servidor num redirecionamento.

#### Microsoft 365
Preenche o menu **Microsoft 365**: Geral, Licenças, Uso SharePoint & OneDrive, Exchange, Segurança (Microsoft Secure
Score em %, administradores globais, contas sem MFA, SPF/DMARC/DKIM), Saúde dos serviços e as **Melhorias**. Há três jeitos:
- **Conexão** (🔑 Conexões › Microsoft 365): App Registration no tenant do cliente, com as permissões de **aplicativo**
  do Microsoft Graph (todas só de leitura) `Directory.Read.All`, `Organization.Read.All`, `Reports.Read.All`,
  `Sites.Read.All`, `SecurityEvents.Read.All`, `ServiceHealth.Read.All`, `AuditLog.Read.All` e
  `UserAuthenticationMethod.Read.All`, e o consentimento de administrador. Se faltar uma permissão, o resto vem e a
  revisão avisa qual falta.
- **Minha conta Microsoft** (mesma tela): login com a sua conta, com as mesmas permissões delegadas. Veja abaixo.
- **Planilha do script de assessment** (.xlsx): envie em *Importar arquivo* ou dentro do ZIP.

As regras do Exchange só vêm pela planilha, e a saúde dos serviços só pela conexão. Os nomes ocultos nos relatórios
são uma opção do tenant (*Configurações da organização › Relatórios*). O Microsoft 365 não entra no Baseline Geral.

#### Login com a sua conta Microsoft (Azure, Microsoft 365, Entra ID, Secure Score, Azure Recovery e Defender)
Em 🔑 Conexões, escolha **👤 Minha conta Microsoft** e clique em **Entrar**. A senha e o MFA são digitados só na página da
Microsoft. O book recebe o que a sua conta pode ver.
- **Azure:** role *Reader* nas assinaturas. **Microsoft 365:** *Leitor Global* para trazer tudo. Na primeira vez, o tenant
  pode pedir a aprovação de um administrador. Sem ela, marque *Usar só as permissões já aprovadas* (parte dos dados pode faltar).
- **Entra ID** e **Secure Score:** *Leitor de Segurança* ou *Leitor Global*. **Azure Recovery:** *Backup Reader* (ou *Reader*).
  **Defender for Endpoint:** acesso de leitura aos dispositivos no portal do Defender.
- **Pelo site, sem login no Book Técnico:** o botão **Entrar com a Microsoft** também funciona. A sessão fica presa ao navegador
  de quem entrou (cookie próprio, HttpOnly) e só ele a usa.
- **Entrar com código** serve para quando o servidor está em outra máquina (microsoft.com/devicelogin).
- **Outros sistemas:** Google Workspace, Sophos, Meraki, CrowdStrike, Tenable etc. não têm um aplicativo público de login
  como o da Microsoft: pedem conta de serviço ou chave de API. O GLPI tem a *Sessão do navegador*. AWS e OCI: veja abaixo.

#### Login com a sua conta AWS (IAM Identity Center) e OCI
- **AWS — 👤 Minha conta (Identity Center):** o mesmo login do `aws sso login`, sem access key e sem cadastrar nada.
  Informe a **URL do portal de acesso** (ex.: `https://empresa.awsapps.com/start`) e a **região do Identity Center**.
  Clique em **Entrar com a AWS**: a página da AWS abre com o código já preenchido; confira, entre e permita. O book usa
  credenciais temporárias do papel escolhido (*ID da conta* e *Papel / permission set*; com uma conta e um papel só, podem
  ficar vazios). Prefira um papel de leitura, como `ReadOnlyAccess`. Funciona no site e no app local; a sessão vale ~8 h.
- **OCI — 👤 Minha conta (login Oracle):** o mesmo login do `oci session authenticate`, sem chave de API. **Só no app local**
  (Book Técnico aberto no mesmo computador do navegador): a Oracle devolve a sessão para `http://localhost:8181`, então a
  porta 8181 precisa estar livre. O app cria uma chave só para a sessão e confere que o token veio para ela. A sessão é
  renovada sozinha por até 24 h. No site, use a chave de API.
- As duas sessões ficam só na memória do servidor (nunca no banco, no backup ou no navegador) e são só de quem entrou.
- **Onde fica a sessão:** nunca no banco, no backup, na transferência de books ou no navegador. Sem login no app, fica no
  computador, cifrada pelo Windows (`%LOCALAPPDATA%\BookTecnico`). Com login no app, fica só na memória do servidor e só
  quem entrou usa. Os books automáticos do site precisam do App Registration.
- **Aplicativos usados:** os da Microsoft para linha de comando (Azure CLI e Graph Command Line Tools). Se a empresa bloqueia
  esses, informe um *Client ID próprio* (aplicativo público, URI de redirecionamento `http://localhost`).

#### Google Workspace
Mesmas seções do Microsoft 365, num menu **Google Workspace** próprio (criado na primeira sincronização):

| Seção | O que vem |
|---|---|
| **Geral** | domínio principal, domínios, usuários, ativos, suspensos/arquivados e licenciados |
| **Licenças** | compradas, atribuídas e livres por edição (relatório de uso do cliente) + gráfico |
| **Drive** | uso do Google Drive por usuário, indicadores e gráfico dos maiores |
| **Gmail** | uso das caixas, última atividade, caixas sem atividade há 1 ano ou mais |
| **Segurança** | contas ativas sem verificação em duas etapas, super administradores e delegados, alertas do **Alert Center** no mês e SPF/DMARC/DKIM (seletor `google`) de cada domínio |
| **Saúde dos serviços** | incidentes do painel de status público do Google Workspace no mês |

As recomendações (2SV, DMARC/DKIM, excesso de super admins, alertas altos em aberto, licenças sobrando) vão para
**Operações › Melhorias**. Não existe um "Secure Score" do Google pela API, então essa parte não tem pontuação.

**Configuração:** no Google Cloud, crie uma **conta de serviço** e uma chave JSON e ative as APIs *Admin SDK*,
*Enterprise License Manager* e *Alert Center*. No **Admin Console › Segurança › Acesso e controle de dados ›
Controles de API › Delegação em todo o domínio**, adicione o Client ID da conta de serviço com os escopos mostrados
em 🔑 Conexões › Google Workspace (todos de leitura). Na conexão, informe o **e-mail de um super administrador** —
a conta de serviço lê em nome dele, sem alterar nada. Os relatórios de uso do Google chegam com 2 a 4 dias de
atraso: o Book Técnico usa o dia mais recente que já tem dados.

#### Padrões da equipe (o que já vem marcado)
Em **⚙️ Configurações › Administrador › 📋 Padrões da equipe** (só administradores) ficam os padrões da equipe. Valem para books **criados do zero**; um book
copiado (⧉ próximo mês) mantém o que estava no original e os books antigos não mudam.

| Onde | Padrão de fábrica |
|---|---|
| Painéis de indicadores | Estilo Destaque, cada painel com a cor dele. Dá para mudar o geral ou só um painel (backup, servidores, storage, segurança, redes…) |
| Rodapé de governança | Código, área responsável, tipo, status, vigência, classificação e versão já preenchidos |
| Histórico e revisão | Desligados. Valem para os clientes sem escolha própria em 👤 Cliente |
| Comparativo mensal | "Ocultar itens sem mudança" ligado. Liga sozinho quando existe o book do mês anterior; sem ele, fica desligado |
| Cloud Security Score (todas as clouds) | Recomendações ligadas; problemas/alertas desligados; comparativo e evolução ligados (só aparecem com pontuação de um mês anterior) |
| Topologia de rede | Livre |
| Sincronização e importação | Zabbix só Desastre e Alta; servidores sem alerta de fora; riscos de segurança só Crítica e Alta; backup só políticas / agendamentos |
| Firewalls, backup e chamados | Aviso de período sem dados ligado; planilha de regras do firewall marcada; prazo padrão do GLPI 0 (só o SLA do GLPI) |

Cada pessoa pode ter os seus em **Usuário › 📊 Indicadores e capa** (estilo e cor dos painéis, comparativo, Cloud Security, topologia,
governança e sumário; um assunto aberto por vez, com o resumo do que está escolhido no título) e em **Usuário › Importação padrão**.
**↺ Usar o da equipe** (ou **↺ Redefinir**, na importação) volta ao padrão da equipe.

#### Topologia de rede (desenho automático + itens manuais)
Ao sincronizar **🌐 Redes**, cada cloud (e cada conta) ganha no seu **Networking** um bloco **🗺️ Topologia de rede**
desenhado a partir da API, no lugar da imagem vazia de topologia:

| Cloud | O que aparece |
|---|---|
| OCI | VCNs e subnets (pública/privada), Internet/NAT/Service Gateway, LPG (peering local), **DRG** com os anexos, IPSec e FastConnect |
| AWS | VPCs e subnets, Internet/NAT/VPN Gateway, peerings, **Transit Gateway** com os anexos, VPN e Direct Connect |
| Azure | VNets e subnets, gateway de VPN/ExpressRoute, Azure Firewall, Bastion, NAT, peerings e conexões VPN/ExpressRoute |
| GCP | Redes VPC e subnets por região, Cloud NAT, Cloud VPN, Interconnect, peerings e saída para a internet |

**Zona da cloud e caminho de cada subnet (OCI, AWS e Azure):** a sincronização lê as **tabelas de rota** e descobre o
caminho de cada subnet pela rota padrão (0.0.0.0/0): **Internet** (Internet Gateway), **NAT**, **VPN**, **DRG/Transit
Gateway**, **Firewall/NVA** (UDR da Azure ou IP privado da OCI) ou **isolada**, além das rotas privadas (ex.: on-premises
pela VPN ou pelo DRG). No Livre e no Detalhado tudo fica **dentro da zona da cloud** (moldura com o nome da cloud e as regiões):
em cima as saídas usadas (Internet Gateway, NAT Gateway, Service Gateway, VPN Gateway, DRG/Transit Gateway), embaixo as
redes com a lista de subnets e uma etiqueta do caminho de cada uma (ex.: `NAT · VPN`). Cada rede liga só às saídas que
usa, e só as saídas saem da zona: para a **Internet** e para o **On-premises** (com o nome da VPN/IPSec/FastConnect).
Na Azure, subnet sem UDR nem NAT Gateway aparece com a saída padrão para a internet. Books sincronizados antes ou sem
rotas (GCP) usam os gateways e as ligações já conhecidos. Para voltar ao desenho antigo, desligue **☁️ Zona da cloud**
nas opções do bloco (as posições arrastadas de cada desenho ficam guardadas à parte).

Três estilos, nesta ordem no editor:
- **✋ Livre** (padrão): a zona acima com linhas curvas e tudo o que a sincronização achou (internet, NAT, VPN, hubs,
  firewall, Service Gateway, peering), com as opções de resumo abaixo.
- **🗺️ Detalhado**: a mesma zona com **linhas retas** (ângulo reto) e só os caminhos principais (internet, NAT, VPN, hubs
  e firewall); serviços da cloud e peering ficam de fora. No vCenter/Oracle VM é a árvore de cima para baixo (switches
  como vDS/vSwitch desenhados como equipamentos e as redes embaixo).
- **▦ Compacto**: um **cartão por tipo de caminho** (Internet, NAT, VPN/on-premises, cada hub com o nº de VPNs,
  firewall, serviços, peering, isoladas) listando as redes de cada um; a mesma rede aparece em todos os cartões que
  usa. No vCenter/Oracle VM, um cartão por switch com as VLANs.

Os três se editam arrastando, como no draw.io. No editor dá para trocar o estilo, esconder redes e ligar/desligar
subnets e gateways; a escolha feita no editor continua na próxima sincronização. Quem salvou *Detalhado* como padrão
da equipe em Configurações continua com ele.

**Editar em qualquer estilo.** A barra de ferramentas, em grupos como num editor de imagem (*Inserir*: Equipamento e
Área · *Editar*: Ligar a…, Editar, Remover e Limpar · *Histórico* · *Zoom* · *Exibir*: Camadas e Reorganizar, com a barra
de dicas ao lado), aparece nos três estilos. **Ao escolher Detalhado ou Compacto, o desenho se reorganiza sozinho**
(como o *↺ Reorganizar*; as áreas ficam e Ctrl+Z desfaz); o **Livre** mantém as posições, para não perder o que já foi
editado. As opções do desenho (gateways, linhas até as saídas e os caminhos da subnet, cada um com a sua descrição)
ficam no painel *🎛️ Opções do desenho*. O desenho automático continua até você mexer:
ao arrastar algo ou criar uma área, as posições passam a ficar guardadas **para aquele estilo** (cada estilo tem as
suas), o estilo fica fixo no bloco e as linhas continuam como no desenho automático (curvas no Livre; retas no Detalhado,
no Compacto e na árvore do vCenter). Os nomes das linhas procuram um lugar livre ao longo da linha, sem cair uns em cima
dos outros nem dos cartões. *↺ Reorganizar* volta ao desenho automático do estilo (as áreas ficam). A edição está
descrita abaixo.

**Desenho menos poluído (zona da cloud, estilo Livre).** No editor:
- Caixa **📋 Resumir linhas** (junto do estilo, marcada por padrão): resume como descrito abaixo. Desmarcada, o desenho
  fica completo como era antes (todas as linhas, cada túnel com o seu rótulo e as redes na ordem da sincronização).
- *Caminhos da subnet no desenho*: desmarque um tipo (ex.: *Hub* ou *Peering* de redes de teste ou só internas) e
  somem as etiquetas desse tipo nas subnets, as linhas e a saída correspondente; a legenda acompanha.
- *Linhas das redes até as saídas* (com *Resumir linhas* marcada): **Só hubs, firewall e VPN** (padrão; internet, NAT e serviços
  ficam só nas etiquetas das subnets), **Todas** ou **Nenhuma**.
- Resumindo, as redes de um mesmo hub ficam juntas (menos linhas cruzadas) e vários túneis entre o mesmo hub e o on-premises viram
  uma linha só, com o 1º rótulo e "+N" (os rótulos não se amontoam nem caem em cima dos cartões).

**Logotipos dos fabricantes.** Por padrão a cloud aparece com o logotipo dela (Oracle, AWS, Azure, Google Cloud,
VMware…) e equipamentos como FortiGate, Veeam, Hyper-V e Kubernetes com o do fabricante. Para trocar: clique direito ›
*🎨 Ícone e cor…*; *↩ Voltar ao ícone e à cor originais* devolve o logotipo. A janela de ícones tem a categoria
*🏷️ Fabricantes*, com os mesmos logotipos do catálogo de Conexões.

**☁️ Zona da cloud: sim ou não.** No Livre e no Detalhado de uma cloud, o editor tem, logo abaixo do estilo, a opção *☁️ Zona da
cloud (caminhos NAT, internet, VPN)*. Desmarcada, o desenho vira a árvore simples (cloud → hubs → redes), sem a moldura
da zona.

**🧹 Limpar o quadro.** Para montar o desenho do zero: *🧹 Limpar* na barra (ou clique direito no vazio › *Limpar
quadro*) esconde todas as redes e hubs e apaga equipamentos, ligações e áreas. As redes voltam em *🌐 Redes no
desenho*; **Ctrl+Z** desfaz a limpeza.

**🧩 Topologia livre (backup, VMs…).** Bloco à parte, sem redes da cloud: um desenho de arrastar para mostrar o fluxo
de backup, as VMs de um host, uma aplicação… Tem, além dos equipamentos da topologia de rede, **VM**, **host /
hypervisor**, **servidor de backup**, **repositório de backup**, **fita / LTO**, **bucket / storage em cloud** e **banco
de dados**. As ligações têm os mesmos tipos da topologia de rede (VPN, MPLS, Peer link, Ethernet… ou *Só a linha*), com
**linha**, **cor**, **seta** e nome. Usa o mesmo editor (áreas, ligar puxando, desfazer,
zoom, ícones próprios).

**Copiar o book para o mês seguinte.** Copiando tudo, as topologias vêm exatamente como estão. Copiando *só a
estrutura*, a topologia de rede vem sem as redes (elas voltam na próxima sincronização), mas com os equipamentos,
ligações, áreas, redes escondidas e posições arrastadas, que se aplicam de novo às mesmas redes. A topologia livre não
depende da sincronização e vem igual nos dois casos.

**✋ Editar o desenho (Livre, Detalhado e Compacto).** O desenho é uma área de edição parecida com a do draw.io, com o
desenho automático como ponto de partida:
- **Arraste** a cloud, os hubs, as redes e os equipamentos. Eles se alinham numa grade de 10 px e as ligações
  acompanham, saindo pela lateral quando os elementos ficam lado a lado.
- **Selecionar vários:** arraste no vazio para laçar, ou use **Ctrl+clique** (ou Shift+clique) para somar ou tirar
  um item. Arrastar qualquer um move todos; um clique simples num deles deixa só ele selecionado. Com vários
  selecionados, *🗑️ Remover* (ou Delete) vale para todos e *✏️ Editar* abre nome e detalhe de todos de uma vez
  (campo vazio mantém o de cada um).
  **Ctrl+A** seleciona tudo. **Duplo clique** num equipamento, rede, hub ou saída (NAT, internet…)
  seleciona também tudo o que está ligado nele, para mover o grupo; na cloud, tudo o que está dentro dela.
- **Áreas:** *▭ Área* cria um retângulo com título (ex.: *Matriz SP*, *DMZ*, *Região sa-saopaulo-1*). Com itens
  selecionados, a área já nasce em volta deles. Arrastar a área leva junto o que está dentro; o canto inferior direito
  redimensiona; um clique abre título, cor e *Excluir área* (os itens de dentro continuam).
- **Ligar puxando:** o item selecionado mostra quatro bolinhas; puxe uma até outro item. *🔗 Ligar a…* continua como
  alternativa (selecione, clique no botão e depois no destino).
- **Editar a ligação no desenho:** clique na linha para abrir o balão. Vale para as feitas à mão e para as da
  sincronização. O **Tipo** pode ser VPN, MPLS, Link dedicado, Peering, Peer link, Ethernet, Fibra óptica, SD-WAN, Wi-Fi,
  Internet, Backup… e, no fim da lista, **✏️ Customizado…**, em que você escreve o **nome da ligação**. Em *Mostrar*, dá para
  tirar do desenho a ligação ou só o nome dela, sem perder o que foi configurado.
- **Linha, cor e seta:** no mesmo balão, a linha pode ser direta, tracejada ou pontilhada, com qualquer cor, e o fluxo (seta) aponta
  para o destino, para a origem ou para os dois lados. **— Sem fluxo** tira a seta, **⇄ Inverter** vira a seta para o outro
  lado e **🗑️ Excluir** apaga a ligação (as automáticas só saem do desenho e voltam pela lista *Ligações*, com *👀 Reiniciar exibição*
  ou na próxima sincronização). Ligação nova já nasce apontando de quem você puxou para onde soltou.
  Vale também para as ligações automáticas da topologia de rede (clique na linha); a escolha continua depois de sincronizar.
  Trocar o **tipo** volta a linha e a cor para as do tipo.
- **Mover uma ligação:** arraste a linha (ou o rótulo) pelo meio, inclusive as automáticas (rede → hub, saídas,
  túneis): ela passa a curvar pelo ponto escolhido. Duplo clique na linha (ou clique direito › *↺ Endireitar*) volta ao
  traçado automático; *↺ Reorganizar* endireita todas.
- **Desfazer e refazer:** *↶ ↷* ou **Ctrl+Z** / **Ctrl+Shift+Z** (ou Ctrl+Y), com até 80 passos: arrastes, áreas,
  ligações, itens, redes escondidas e *Reorganizar*. Digitação seguida num campo vira um passo só.
- **Zoom:** *− 100% +* ou Ctrl + roda do mouse (50% a 300%). Com zoom, o desenho rola dentro da área de edição.
- **Teclado:** setas movem (com Shift, 5× mais), **Delete** remove (equipamentos, ligações e áreas; uma rede só é
  escondida e volta em *🌐 Redes no desenho*), **Esc** tira a seleção.
- **🌐 Redes no desenho:** lista com busca (aparece com mais de 6 redes), contagem (*12 de 15 no desenho*), *Todas* /
  *Nenhuma* e, em cada rede, CIDR, região e quantos gateways ela tem. Um clique mostra ou esconde a rede.
- **＋ Equipamento** abre a **janela de ícones**, separada por categoria: *Rede e switches*, *Segurança*, *Fortinet*
  (FortiGate, FortiClient, FortiAP, FortiSwitch, FortiAnalyzer, FortiManager), *Servidores e VMs*, *Windows e
  Microsoft* (servidor/estação Windows, AD, Entra ID, M365, Exchange, Teams, SharePoint, SQL Server), *Oracle Cloud*,
  *AWS*, *Azure*, *Google Cloud* (os principais serviços de cada uma), *Backup e storage*, *Usuários e escritório* e
  **Meus ícones**, com busca (ex.: *ec2*, *vpn*, *veeam*). Os ícones de fabricante são fichas genéricas (cor + sigla);
  para o logotipo oficial, envie a imagem em *Meus ícones* (📁 Enviar imagem ou 🔗 Importar do link).
- **Em cascata:** cada item novo nasce no ponto pedido e, se ali já houver algo, desce 30 px na diagonal até achar um
  lugar livre. Nada novo cai em cima do que você já arrumou.
- **Botão direito:**
  - *no vazio:* adicionar equipamento ali (com os últimos usados à mão), criar área, selecionar tudo, camadas e
    reorganizar;
  - *num item, rede, hub ou na cloud:* **🎨 Ícone e cor…** (abre a mesma janela; numa rede só o ícone e a cor mudam, o cartão
    com CIDR e subnets continua. A categoria *🌐 Redes* tem os ícones de rede, e **↩ Original** devolve o da sincronização), nome e detalhe, ligar a…, duplicar, criar área
    em volta, **🙈 Ocultar do desenho** (em qualquer nó: rede, hub/DRG, a própria cloud ou um item; não apaga nada) e,
    nos itens, **🗑️ Remover**. Para voltar: botão direito no vazio › *Mostrar ocultos* (ou Ctrl+Z);
  - *com vários selecionados:* ícone e cor de todos, criar área em volta, duplicar e remover;
  - *numa área:* título e cor, selecionar o que está dentro, adicionar equipamento dentro e excluir;
  - *numa ligação:* tipo, nome, linha, cor e fluxo, inverter, sem fluxo, tirar do desenho e excluir.
- **👁 Camadas:** esconde ou mostra tipos inteiros de itens: *equipamentos*, *redes/hubs/cloud*, *ligações
  automáticas*, *ligações manuais*, *rótulos das ligações*, *áreas* e *legendas*. Vale no editor e no book (PDF, Word,
  HTML e apresentação). O botão mostra quantas camadas estão escondidas; *Mostrar tudo* volta todas.
- **Peering entre redes:** aparece como etiqueta na rede (*↔ VCNPROD*). Como linha tracejada só se ligar
  *↔ Peering entre redes como linha* em 👁 Camadas (antes, ao editar o Detalhado, essas linhas apareciam sozinhas).
- **O nó da cloud** (ex.: *Oracle Cloud*, com as regiões embaixo) é a raiz do desenho: a conta/tenancy, de onde saem os
  hubs e as redes. Não é a internet (a saída para a internet é a etiqueta *Internet* na rede). Se não quiser mostrá-lo,
  botão direito › *Ocultar a cloud*.
- **↺ Reorganizar** volta tudo para a posição automática (dá para desfazer).
- Posições e áreas ficam gravadas no book e continuam na próxima sincronização. Uma rede nova que chegar depois entra
  na posição automática; arraste-a ou use *Reorganizar*. O PDF, o HTML e o Word saem exatamente como ficou na tela.

**Itens e ligações.** No editor do bloco, em *Itens e ligações*:
- **Equipamentos:** todos os da janela de ícones. Cada item tem o botão do ícone (clique para trocar), nome, um
  detalhe (ex.: IP, local) e fica **acima** (padrão, como o on-premises) ou **abaixo** da topologia.
- **Ícones próprios:** em *🖼️ Meus ícones* (no topo da lista ou na janela de ícones): *📁 Enviar imagem* (PNG, JPG,
  GIF, WEBP ou SVG, até 2 MB) ou *🔗 Importar do link*. A imagem é
  copiada para dentro do book (o link pode sair do ar depois) e desenhada sempre em **40×40**, sem distorcer, como
  qualquer outro equipamento. Com o servidor, quem baixa o link é o servidor, e ele só aceita endereços públicos
  (localhost, redes privadas e o endereço de metadados da cloud são recusados) e SVG sem scripts. Sem servidor, o
  navegador tenta baixar e só consegue se o site permitir (CORS); se não, baixe o arquivo e use *Enviar imagem*.
- **Ligações:** uma linha para cada ligação, **todas** elas: as da sincronização, as feitas à mão e as customizadas. O 👁
  põe ou tira do desenho; clicar na linha abre a edição (tipo, nome, linha, fluxo, cor, nome no desenho) com **↺ Padrão**
  (volta ao que veio da sincronização) ou **🗑️ Excluir**. **👁 Por tipo** mostra ou esconde todas de um tipo de uma vez; com
  mais de 8 ligações há busca. **＋ Ligação** liga um item a outro item, à cloud (raiz), a um hub (DRG, Transit Gateway…) ou a
  uma rede. A legenda mostra só os tipos usados. Ligação para uma rede escondida não aparece.
- Dá para montar a topologia **só com itens manuais**, sem sincronizar nada. Itens, ligações e ícones **continuam**
  quando as redes são sincronizadas de novo.

#### Painéis de Storage e Backup
A sincronização também monta painéis no visual dos books de referência, acima das planilhas. Os painéis de
**Servidores / VMs**, **Object Storage** e **Storage On-Premises** vêm **desmarcados** na revisão (as planilhas e os gráficos
já trazem esses dados): marque-os na revisão ou adicione o bloco depois pela lista de blocos. O de Backup vem marcado.

| Painel | De onde vem | Onde fica |
|---|---|---|
| **Object Storage — painel** | **💾 Storage** da cloud (buckets): quantidade de buckets, volume total, compartimentos, regiões, buckets por compartimento, rosca do volume e buckets com/sem consumo | Storage da cloud |
| **Servidores / VMs — painel** | **🖥️ Servidores** da cloud: OCPUs/vCPUs, memória, compartimentos, SO sem suporte, VMs por compartimento, sistemas operacionais, ambientes e ciclo de vida do SO | Servidores da cloud |
| **Backup — painel** | **🗄️ Backup** da cloud: políticas por compartimento, agendamentos incrementais e Full (ou, sem políticas, os backups do mês com concluídos e falhas). Sem política nem backup no período, o painel não é criado | Backup da cloud |
| **NAS / SAN — painel** (Storage on-premises) | Conexão **🗄️ Storage (SNMP)**: equipamentos, localidades, saúde do parque, origem dos pontos de atenção, capacidade crítica (uso ≥ 80%), pontos críticos e aviso de firmware. Vem marcado na sincronização | Storage Físico › SAN / NAS / On-Premises — ou a seção onde o painel já estiver (ex.: NAS) |

Na lista de blocos há mais três painéis, preenchidos por uma planilha do book: **Segurança** (vulnerabilidades por severidade e
sistema), **Redes** (redes, sub-redes, endereços e faixas que se sobrepõem) e **Indicadores** (genérico, para qualquer planilha).

**Estilo do painel:** todos têm 6 estilos (**Destaque, Mosaico, Executivo, Compacto, Noturno e Clássico**) e a cor à escolha no
editor. **Usar este estilo em todos os painéis do book** copia a escolha para os outros. Books antigos ficam no Clássico. O estilo
vale na pré-visualização, no PDF e no HTML; a **apresentação** usa o visual próprio dos slides.

**Preencher pela planilha:** no editor de cada painel (Servidores / VMs, Object Storage, Backup e Storage On-Premises),
**📋 Preencher pela planilha** escolhe uma planilha do book (as da própria seção aparecem primeiro, com ★; quando o painel
está numa seção que tem planilha, aparece o botão **Usar esta planilha**). As colunas são reconhecidas pelo nome e podem
ser trocadas (ex.: **Agrupar por** Ferramenta), e **Valores usados** mostra as linhas que entram. O painel acompanha a
planilha: ao editar as linhas, os indicadores do book são recalculados.

**O que aparece no painel:** além das partes (quadros, gráficos, resumo), cada indicador do topo pode ser desligado
em **Indicadores mostrados** (ex.: tirar "Full" do Backup, "Memória" das VMs ou "Regiões" do Object Storage), e
**Fonte no rodapé** mostra a linha "Fonte: …" no fim do painel (vem desligada). Vale para a pré-visualização, o PDF e o Word.

#### Storages físicos via SNMP (Dell, Seagate, Synology, QNAP, TrueNAS)
Em **🔑 Conexões › 🗄️ Storage (SNMP)**, cadastre um storage por linha: `endereço ; nome ; comunidade ; localidade ; fabricante`
(só o endereço é obrigatório; nome e localidade vêm do SNMP quando ficam em branco; comunidade vazia usa a
**comunidade padrão**, então storages da mesma localidade podem ter comunidades diferentes). Também dá para separar
com `:` (ex.: `10.0.0.40 : NAS-FILIAL : comunidade : Filial`); endereço IPv6 com outros campos precisa de `;`.
As comunidades de cada linha ficam só no servidor: a tela mostra `••••••••` no lugar delas e, ao salvar, a gravada
volta para a mesma linha. Linhas no formato antigo (`endereço ; nome ; localidade ; fabricante ; comunidade`) continuam
valendo e passam para a ordem nova ao abrir e salvar a conexão. Habilite o **SNMP v2c** (somente
leitura) em cada equipamento e libere a porta **UDP 161** a partir do servidor do Book Técnico. O fabricante é detectado sozinho:

| Fabricante | O que é lido |
|---|---|
| **Synology** | modelo, DSM e atualização disponível, status do sistema, fontes e ventiladores, discos com falha, RAID degradado/com falha e capacidade dos volumes |
| **QNAP** | modelo, volumes (tamanho, livre e status) e discos (status e SMART) |
| **TrueNAS** | saúde dos pools (online, degradado, com falha) e capacidade (pela MIB do TrueNAS ou por `/mnt/<pool>`) |
| **Dell** | PowerVault ME4/ME5 (status, sensores como bateria e fontes, firmware), EqualLogic (saúde, capacidade e discos) e Compellent (status global) |
| **Seagate** | Exos / AssuredSAN (status, sensores e firmware) |

O que o modelo não expõe por SNMP fica em branco; a capacidade usa a HOST-RESOURCES-MIB quando a MIB do fabricante
não informa. Classificação: **crítico** (falha de disco/RAID/fonte ou uso ≥ 90%), **hardware** (alertas), **capacidade**
(uso ≥ 80%) ou **OK**. Um storage que não responder vira aviso, e os outros entram no book normalmente.

#### Vulnerabilidades (CVEs): clouds, Wazuh, Microsoft Defender, CrowdStrike e Tenable/Nessus
A seção **Operações › Vulnerabilidades** recebe uma linha por **CVE**, com severidade, CVSS, servidores afetados,
ação sugerida e a fonte, mais indicadores e um gráfico por severidade. As fontes podem ser usadas juntas:

| Fonte | Como ligar |
|---|---|
| **Clouds** (OCI, AWS, Azure, GCP) | Na sincronização, marque **🐞 Vulnerabilidades (CVEs)**. Usa o serviço de segurança de cada cloud (tabela acima). Vem desmarcado. |
| **Wazuh** | Conexão **🐺 Wazuh**: URL da API do manager (porta 55000), usuário e senha. No **Wazuh 4.8 ou mais novo**, informe também o **indexer** (porta 9200), onde ficam os CVEs. Opcional: grupo de agentes. |
| **Microsoft Defender for Endpoint** | Conexão **🛡️ Defender**: App Registration com a permissão de **aplicativo** `Vulnerability.Read.All` (API WindowsDefenderATP), com consentimento de administrador. Opcional: grupo de dispositivos. |
| **CrowdStrike Falcon** | Conexão **CrowdStrike**: API client com o escopo `Vulnerabilities: Read` (e `Hosts: Read`) e a nuvem do Falcon (us-1, us-2, eu-1, gov-1). Traz os CVEs abertos do **Spotlight**, com os hosts e a remediação. |
| **Tenable / Nessus** | Conexão **Tenable**: URL (`https://cloud.tenable.com` ou o Nessus na porta 8834) e as chaves da API. Lê o último scan concluído (ou o que tiver o nome informado); nas mais graves, busca os CVEs, o CVSS e a solução do plugin. |

Na sincronização, escolha as **severidades** que entram no book (padrão: Crítica e Alta). O book automático usa a
mesma escolha.

#### Função dos servidores
A coluna **Função** é preenchida pelo nome do servidor, com siglas e produtos conhecidos: ZBX (Zabbix), NDD
(Print Server), Jira, Confluence, Jenkins, GitLab, SonarQube, GLPI, Wazuh/SIEM, SAP, TOTVS/Protheus, Exchange,
vCenter/ESXi, Citrix/VDI/RDSH, WSUS/SCCM, Kafka/RabbitMQ, Elastic/Graylog e outros, além das regras gerais
(firewall, AD, banco, web, aplicação, backup…). **DR** é um complemento: `SQL-DR01` vira "Banco de Dados (DR)" e só
`SRV-DR` vira "Disaster Recovery". Sem pista no nome, fica em branco.

#### Importar chaves
Em **Conexões › 📥 Importar chaves**, envie os arquivos de credencial e o formulário é preenchido sozinho:
`~/.oci/config`, chave `.pem`, CSV de access key da AWS, `~/.aws/credentials`, JSON da conta de serviço do GCP,
JSON do `az ad sp create-for-rbac` e JSON com várias conexões (`{"providers": {…}}`).

As credenciais ficam **somente no servidor** (no banco ativo: tabela/coleção `connections`). A API devolve os
segredos mascarados. Os conectores não usam SDK: as assinaturas (SigV4, OCI HTTP Signature, OAuth, JWT) são feitas
com o `crypto` do Node e foram testadas com respostas simuladas, incluindo o vetor oficial da AWS. Ainda não foram
testadas contra contas reais.

### Preencher tudo de uma vez com um ZIP 📦
Use **⬆ Importar arquivo… › 📦 ZIP baseline** em "Novo book" (cria um book novo) ou, com o book aberto, o botão **Importar** do topo.
Em **👤 Cliente › ⇅ Transferir books › Importar › Baixar modelo de ZIP** você recebe a estrutura pronta com `LEIA-ME.txt`.

| No ZIP | Vai para |
|---|---|
| `manifest.json` | capa: `cliente`, `mes`, `ano`, `area`, `responsavel`, `time`, `subtitulo`, `governanca{}`, e `textos{"Seção": "texto"}` |
| `logo.png` (na raiz) | logo do cliente na capa |
| `oci/servidores.csv`, `aws/storage.xlsx`, `azure/redes.csv`, `vmware/rvtools.xlsx`, `oci/baseline.csv` | a pasta indica o provedor e o nome indica a seção; exports nativos são reconhecidos |
| `azure/recursos.csv` (portal Azure › Todos os recursos › Exportar para CSV, em inglês ou português) | vira o **Baseline** (contagem por tipo: VMs, scale sets, AKS, SQL, storage accounts…). Esse export não traz IP, SO nem estado: para Servidores e Backup use a sincronização pela API |
| `operacoes/incidentes.csv`, `book/equipe.csv` … | seções que casam pelo nome |
| `aws/geral.csv` (ou `tenant.csv` dentro da pasta da cloud) | **Geral › Tenant** daquela cloud (colunas no formato da cloud, como na tabela acima) |
| `aws/security-score.csv` | pontuação do **Cloud Security Score** na Segurança daquela cloud. Colunas: `Conta`, `Pontuação` (0–100, ou com `Máximo`), `Fonte`, `Detalhe` |
| `aws/security-recomendacoes.csv`, `aws/security-alertas.csv` | recomendações e alertas do mesmo bloco (as colunas do arquivo viram as colunas da planilha). Os três arquivos de uma cloud se juntam num bloco só |
| `oci/networking/topologia.png` | imagens na seção indicada pelas pastas |
| `book/objetivo.txt` / `.md` | texto da seção |
| `*.book.json` | projeto completo usado como base |

**Para testar:** a pasta `tools/exemplo-zip/` tem um exemplo pronto com Geral, Security Score (pontuação, recomendações
e alertas) de OCI, AWS, Azure e GCP, servidores, incidentes e `manifest.json`. Para gerar o ZIP:

```powershell
Compress-Archive -Path .\tools\exemplo-zip\* -DestinationPath $HOME\Downloads\exemplo-book.zip -Force
```

Antes de aplicar, uma **tela de revisão** mostra cada arquivo com tipo, provedor, seção de destino e modo
(substituir, acrescentar ou nova planilha). O botão **✎** escolhe as **linhas e colunas** de cada arquivo.
O app aceita também uma pasta-raiz dentro do ZIP e ignora `__MACOSX`, `LEIA-ME` e arquivos ocultos.

**ZIP do baseline da OCI** (CSVs do export, como `TENANCY_compute.csv`, `TENANCY_network_vcn.csv` e `TENANCY_all_resources.csv`):
o app reconhece o export e monta o book **igual à sincronização pela API**:
- Geral › Tenant;
- Servidores, com o painel por compartimento e os nós OKE à parte;
- Storage: volumes e buckets;
- Networking: VCNs e topologia com DRG, IPSec e FastConnect;
- Backup: as políticas e, quando o ZIP traz `block_volumes_backups`, também os backups feitos no mês do book;
- Segurança: os alvos do Cloud Guard (`security_cloud_guards`: o que é monitorado, receitas e estado);
- Baseline Geral.

Vêm **marcados** por padrão os dados de: VCN, all_resources, compute, block volumes, buckets, backups de block volume
e Cloud Guard. Os outros CSVs (identidade, limites, rotas, security lists, políticas…) aparecem **desmarcados**
na revisão. Marque um deles se quiser incluí-lo.

Para mudar o que vem marcado: **⚙️ Usuário › 🗜️ Importação de ZIP › Export em CSV da OCI** (só para você) ou
**Padrões da equipe** (para todos). Um tipo desmarcado lá vem na revisão já convertido (igual à sincronização), só que
desmarcado. "Outros CSVs do export" faz os demais virem marcados.

**Arquivo sem seção no book** (mesmo cartão **🗜️ Importação de ZIP**, só para ZIP):
- **Criar seção nova** (padrão): o arquivo entra numa seção nova, com o nome dele.
- **Não criar seção nova**: o book fica com as seções que já tem; o arquivo vem desmarcado na revisão, e dá para
  marcar e escolher a seção na hora.

> Para ler `.xlsx`, o app carrega a biblioteca SheetJS da internet (CDN). Sem internet, salve a
> planilha como CSV, porque o CSV tem leitor próprio e funciona offline.

### ⚙️ Configurações (dois menus)
Pelo botão **⚙️** no topo do editor ou **⚙️ Configurações** na tela de clientes.

**Usuário** (todos):
- **Preferências:** tema claro, escuro ou igual ao sistema, e **🖥️ Interface**: tamanho da tela (*tela menor*: itens mais unidos;
  *tela grande*: página mais larga e texto maior; sem escolha, decide pela largura do monitor), o que abrir ao entrar (lista de clientes ou o último book editado),
  aviso antes de excluir um bloco preenchido (padrão; dá para desligar ali ou com *Não avisar de novo* na própria janela) e
  reduzir animações, cada opção com uma explicação do que muda. Com login, as escolhas ficam no seu usuário (vale em qualquer computador).
- **Opções de book:** template padrão, menus/seções de cada template, menus extras e comparativo mensal (valem para os novos books de todos).

**Administrador** (só aparece para admins; com o login desligado, todos são admin):
- **Padrões da equipe**, **CSS do book** (global e por cliente) e **E-mail e automação**.
- **Acesso:** usuários, login normal e Microsoft (SAML), **grupos do Entra ID** e **edição simultânea** (bloqueio do book) — abaixo.
- **Dados**, em abas:
  - **Banco de dados:** SQLite ou MongoDB (status, contagens, conexão do Mongo com teste, troca com migração) e **excluir um banco**
    — qualquer um, inclusive o em uso, digitando o nome para confirmar; um backup dele é salvo antes na pasta local.
  - **Backup** e **Lixeira** (abaixo).
- **Logs e auditoria** (abaixo).

### 👤 Janela do cliente
O botão **👤 Cliente** no topo do editor abre, em abas, tudo o que é do cliente e vale para todos os books dele:
**🔑 Conexões**, **🤖 Book automático** e **🎨 CSS do cliente** (só administradores). Os dados da capa continuam em
**Capa & Cliente**, na barra lateral, porque período, subtítulo e ambientes são de cada book.
O menu **📥 Importar** junta tudo o que traz dados para o book: **Sincronizar** e **Arquivo…** (aceita ZIP baseline com vários CSV/XLSX, XLSX, CSV e JSON).

### 🔎 Achar uma seção ou um bloco
- **Seções:** com 8 ou mais, o menu lateral ganha uma busca (**Ctrl+K**). Ela procura no nome da seção e do menu, inclusive
  nos menus recolhidos. *Enter* abre a primeira e *Esc* limpa.
- **Blocos:** a paleta e a janela **＋ Adicionar bloco** vêm separadas por assunto e com busca (ex.: `excel`, `pizza`, `rede`).

### 🤖 Book automático (gerar, salvar na rede e enviar por e-mail)
Em **👤 Cliente › 🤖 Book automático** (no editor) ou **🧰 Mais › ⚙️ Configurações do cliente › 🤖 Book automático** (na página do cliente). Todo mês, no **dia e hora** escolhidos, o Book Técnico gera o book do
**mês anterior**, que já está fechado:
1. Cria o book do mês a partir do **último book** do cliente, com os mesmos menus, seções e textos fixos (equipe,
   ferramentas, objetivo…). Se o book do mês já existir, usa ele.
2. **Sincroniza** com as mesmas escolhas da **última sincronização manual** do cliente (clouds e contas, tipos,
   servidores todos ou do mês, backup, severidades do Zabbix e riscos da Segurança). Aplica direto, sem revisão.
   Conexões criadas **depois** dessa sincronização (ex.: uma API genérica nova) também entram, sem precisar
   sincronizar à mão antes.
3. **Exporta** nos formatos marcados: PDF, Word e/ou HTML. Com mais de um, vai um **ZIP** com todos.
4. **Salva** na pasta da rede do cliente e **envia por e-mail** para a(s) caixa(s) do cliente.

**Configurações:**
- **No cliente** (só administradores alteram): ligar/desligar, dia (1–28), hora, formatos, área, pasta de destino,
  e-mails (vários separados por vírgula), assunto e mensagem (`{cliente}` e `{mes}` são trocados). **▶ Gerar agora**
  roda na hora e mostra o resultado (arquivo, pasta, envio e avisos). A tela mostra a **próxima geração** (no relógio do
  servidor e no seu horário), a **pasta final** e a **prévia do e-mail** enquanto você edita. Se o dia escolhido deste mês
  já passou e o book do mês anterior ainda não foi gerado, ligar o agendamento gera esse book em até 10 minutos.
- **Administrador › ✉️ E-mail e automação:**
  - **SMTP** (Microsoft 365, Gmail com senha de app, servidor próprio) ou **Microsoft 365 (Graph)**: App Registration
    com a permissão de **aplicativo** `Mail.Send`, enviando como a caixa do remetente. Anexos acima de 3 MB vão por
    sessão de upload, até 150 MB.
  - **Enviar e-mail de teste.**
  - **Pasta base:** cada cliente salva em `<pasta base>/<nome do cliente>`.
- **Agenda:** um cliente que só tem books a partir de um mês não gera os meses anteriores a esse. Se a geração falhar,
  tenta de novo de hora em hora, até 3 vezes. O erro fica na tela do cliente e nos logs de auditoria.

**Como funciona:** o servidor abre o próprio app num **Chromium sem janela** e roda a mesma sincronização, montagem e
exportação da tela, então o book automático sai igual ao feito à mão. Fora do container ele usa o Chrome ou o Edge da
máquina, ou o caminho em `BOOK_CHROMIUM`.

**No container:**
- A imagem já traz o Chromium (cerca de 900 MB a mais). Sem book automático, use `BOOK_AUTOMATION=false` no `.env`.
- Os arquivos vão para `/exports`, que é a pasta da máquina definida em `BOOK_EXPORT_DIR` no `.env` (padrão:
  `./books-gerados`).
- Para salvar num compartilhamento de rede, mapeie o compartilhamento nesta máquina e aponte `BOOK_EXPORT_DIR` para ele.

### 📄 Sessão do book original (`sessao-<cliente>.json`)
O `.json` salvo pelo book original (GERAR-BOOK, botão salvar sessão) pode ser usado direto:
- **Arquivo › Abrir projeto (.json)** ou **Novo book › ⬆ Importar arquivo…** (Book Técnico, book original ou ZIP baseline): cria o book com cliente,
  mês e ano do arquivo. Os dois aceitam os mesmos arquivos: o projeto salvo em **Arquivo › Salvar projeto** entra em
  **Importar arquivo › Book Técnico** (com a revisão do que entra), e o arquivo de **⇅ Transferir books › Exportar** abre
  em **Abrir projeto**.
- **Importar** no topo, com o book aberto (ZIP ou sessão do book original): aplica nele. Cliente, mês e ano do book não
  mudam.

O que entra: capa (responsável, time, ambientes, governança preenchida), textos de cada seção, Equipe, Ferramentas,
Serviços Críticos, Melhorias, Próximos Passos, Recomendações de capacidade, storage físico, imagens com a legenda do
original, inventário de servidores, storage, redes e baseline de cada cloud e o relatório do Zabbix (KPIs, resumo, top
CPU/memória, discos em alerta e gráficos).

A revisão mostra cada item antes de aplicar e um relatório com **o que falta preencher** (ex.: área técnica, logo,
Tenant, tabela de backup, nota do Security Score quando o arquivo só tem a imagem), **o que não foi importado** (campos
ou planilhas sem lugar no book, imagens inválidas) e **os ajustes feitos**. Detalhes:
- Com inventários de vários meses, entra o do mês do book; os outros ficam desmarcados.
- Textos de uma cloud que estava desmarcada no original entram desmarcados.
- A nota do Cloud Security Score é lida do texto de Segurança quando ele a cita (ex.: "Security Score 93"). Confira.
- URL e token do Zabbix que o arquivo traz **não** são importados: cadastre o Zabbix em 🔑 Conexões.

### ⇅ Transferir books (ex.: app no jump server → site)

Para clientes cuja rede só é alcançada por um jump server: o app desktop roda lá, gera os books e um arquivo leva tudo para o site.

- **Exportar** (**🧰 Mais › ⚙️ Configurações do cliente › ⇅ Transferir books › Exportar…**): abre uma janela própria para escolher os books (todos os anos) e as conexões. *Não levar as senhas*: o destino mantém as senhas que já tem (as novas ficam em branco). *Levar no arquivo, com senha*: as credenciais vão cifradas no arquivo (AES-256-GCM, chave pela senha do arquivo) — passe a senha por outro canal. Com login ligado, só administradores exportam com senhas (fica na auditoria).
- **Importar** (**⚙️ Configurações do cliente › ⇅ Transferir books › Importar**, soltando ou escolhendo o arquivo, ou **⬆ Importar books** na tela de clientes para um cliente que ainda não existe): mostra o que tem no arquivo e o que já existe (*novo* / *substitui o atual*); você marca o que entra. Na mesma seção fica **Baixar modelo de ZIP**. Substituir pede confirmação; conexões que já existem começam desmarcadas.
- Funciona igual no site e no app desktop (mesmo arquivo `.json`).

### ↶ Desfazer, 🕘 histórico de versões e 💬 revisão
**Desfazer no editor inteiro.** Os botões **↶ ↷** na barra de cima (ou **Ctrl+Z**, **Ctrl+Shift+Z** / **Ctrl+Y**) desfazem
qualquer mudança no book: texto digitado, bloco ou seção excluídos, blocos movidos, capa, importação, sincronização,
restaurar versão. A digitação vira um passo quando você para de digitar; mudanças de estrutura viram passos na hora.
Guarda até 100 passos enquanto o book está aberto. Dentro de um campo de texto, o Ctrl+Z continua sendo o do campo.
O desenho da topologia tem o próprio desfazer; sem nada para desfazer no desenho, a tecla vai para o do editor.

**Histórico de versões** (📁 Arquivo › 🕘 Histórico de versões):
- **Ligado por cliente, desligado por padrão.** Ligue em **👤 Cliente › 🕘 Histórico** (qualquer usuário
  liga ou desliga; com login ligado, basta estar logado) ou pelo botão **Ligar para este cliente** na própria janela do histórico.
  Desligado, nenhuma cópia nova é guardada e "Salvar versão" pede para ligar; as versões que já existiam continuam
  na janela para comparar e restaurar (o restaurar então não guarda o "Antes de restaurar": só o Ctrl+Z desfaz).
  A escolha fica no banco (coleção `client_options`, entra no backup e na troca de banco); sem servidor, no navegador.
- Uma cópia do book é guardada **sozinha antes de cada rodada de edição**, no máximo uma a cada 10 minutos.
  O intervalo, a quantidade guardada e a validade mudam por cliente em **👤 Cliente › 🕘 Histórico**, que também lista os books com
  versões guardadas (**Ver versões**). Com login ligado, só um administrador muda esses limites.
  Assim sempre dá para voltar ao book como estava antes de mexer nele.
- **📌 Salvar versão com nome** em momentos importantes ("Enviado ao cliente", "Antes da revisão").
- **⇄ Comparar com o atual**, ou marque duas versões e compare entre si: mostra o que mudou na capa, em menus,
  seções e blocos (texto palavra a palavra, linhas da planilha, indicadores, imagens).
- **🧩 Recuperar itens…** traz só o que você marcar da versão: menus, seções, blocos excluídos ou alterados e campos da capa.
  Dá para **substituir** o atual ou **adicionar como cópia**; o que não for marcado fica como está. Há busca, filtro, cópia
  automática do book antes de recuperar e **Desfazer** no aviso.
- **↺ Restaurar** troca o conteúdo do book pela versão. O book como estava fica no histórico ("Antes de restaurar"),
  e o Ctrl+Z também desfaz.
- Por padrão ficam as 30 automáticas mais recentes (de até 90 dias) e as 30 com nome mais recentes. As automáticas mais velhas
  saem sozinhas, também dos books que ninguém mais editou (limpeza junto com a da lixeira).
- Cada imagem fica guardada **uma vez só por book**, à parte: as versões apontam para ela. Assim 60 versões de um book
  com fotos não viram 60 cópias das fotos no banco e no backup. A imagem sai quando nenhuma versão usa mais.
- Entram no backup e na troca de banco. Excluir o book de vez (lixeira) apaga o histórico dele. Se não der para guardar a
  cópia automática (disco cheio, por exemplo), o book é gravado mesmo assim e o aviso vai para o log do app.
  Sem servidor, o histórico fica no navegador (IndexedDB).

**💬 Revisão** (botão **Revisão** na barra de cima). **Ligada por cliente e desligada por padrão**: ligue em
**👤 Cliente › 💬 Revisão** (qualquer usuário; com login ligado, basta estar logado). Desligada, o botão do topo e os 💬 dos blocos somem;
os comentários já feitos ficam guardados e voltam ao ligar de novo.
- **💬** em cada bloco (ou no título da seção) comenta aquele trecho. Selecione um pedaço do texto antes e ele entra
  citado no comentário.
- O painel lista os comentários **desta seção** ou do **book todo**, abertos ou resolvidos, com **responder**,
  **✓ resolver**, reabrir, editar (só quem escreveu) e excluir (quem escreveu ou um administrador). **Ir para** leva ao bloco.
- **Situação do book:** Rascunho → Em revisão → Aprovado, com quem mudou e quando.
- Os comentários ficam **fora do book**: não aparecem no PDF, Word ou HTML, não entram no desfazer e podem ser feitos
  com o book aberto só para leitura (outra pessoa editando: escolha o bloco na caixa do comentário).
- **Regras por cliente** (na mesma aba): quem aprova, quem resolve um comentário, aprovar só com tudo resolvido e conferido,
  voltar para *Em revisão* quando o book aprovado é editado, e o que acontece ao **Exportar** um book não aprovado (avisar,
  pedir confirmação ou impedir). Com login ligado, só um administrador muda as regras.
- **Lista de conferência:** até 30 itens para marcar em cada book antes de aprovar, com quem marcou e quando.
- **Situação dos books:** tabela com todos os books do cliente, comentários abertos e conferência, com **Abrir revisão**.
- Sem login no app, o nome de quem comenta é pedido uma vez e fica guardado no navegador.

### 🗑️ Lixeira (com GUID)
Cada **cliente, ano e book tem um GUID**. Excluir não apaga: vai para a lixeira com **quem excluiu e quando**.
- Templates personalizados excluídos também vão para a lixeira (sem GUID; restaurar com o mesmo nome de um template
  que já existe também oferece cópia ou substituir).
- Em **⚙️ › Dados › Lixeira**, o admin busca (nome, GUID, quem excluiu), **restaura** ou **exclui definitivamente**.
- Recriar algo com o mesmo nome gera um GUID novo: a lixeira mostra os dois lado a lado (**"duplicado: existe um ativo"**).
- Restaurar com conflito pergunta: **restaurar como cópia** ("InfraCloud (restaurado)", GUID novo) ou **substituir o atual** (o atual vai para a lixeira).
- Itens não restaurados são apagados sozinhos após **30 dias** (ajustável). Sem servidor (arquivo aberto direto), excluir continua definitivo.

### 📜 Logs e auditoria
Em **⚙️ › Logs e auditoria**, em abas, com período, filtro de texto e exportação CSV:
- **Requisições HTTP:** método, caminho, status, tempo, usuário e IP (dá para ocultar os "sinais de vida" do bloqueio).
- **Banco de dados:** cada gravação (operação, alvo, banco, tempo, erro).
- **Demais informações:** início/parada do servidor, trocas de banco, backups, sincronização do Entra ID, erros.
- **Auditoria:** logins (e tentativas recusadas), saídas, usuários criados/alterados/excluídos, papéis, exclusões e restaurações
  da lixeira, backups e restaurações, exclusão de banco e mudanças de configuração.

Ficam em `data/logs/` (um arquivo por dia): 90 dias, auditoria 1 ano. Senhas, tokens e `sid` são mascarados.

### 🗄️ Backup
Em **⚙️ › Dados › Backup**: books, templates, conexões de cloud, usuários, lixeira e menus padrão num arquivo compactado,
**criptografado com senha** (AES-256-GCM; sem senha, `.json.gz`).
- **Destinos** (vários ao mesmo tempo, cada um com **🔌 Testar destino**): pasta local, **caminho de rede**
  (`\\servidor\pasta` no Windows; no container, monte o compartilhamento como volume), **FTP/FTPS** e
  **bucket da Oracle** (URL pré-autenticada ou chave de API).
- **Fazer backup agora**, **Baixar um backup** e **agendado** todo dia num horário, mantendo os últimos N em cada destino.
- **Restaurar** enviando o arquivo (e a senha): substitui o conteúdo do banco em uso; antes, salva um backup de segurança.
  Login, SAML e destinos de backup (em `data/settings.json`) não são alterados pela restauração.

### 🔐 Login, usuários e login Microsoft (SAML)
Desligado por padrão (o app abre sem senha, como antes). Para ligar, em **⚙️ Configurações › Acesso**:
1. Cadastre um usuário **administrador** (ou, com o login já ligado e nenhum usuário, a tela de **configuração inicial** pede para criá-lo).
2. Cadastre os outros usuários (papel **Usuário** ou **Administrador**) e marque **Exigir login**. Salve: a tela de login aparece.

- Senhas guardadas com `scrypt` (sal por usuário); a sessão é um cookie `HttpOnly`/`SameSite=Lax` (`Secure` em HTTPS) de 7 dias, renovado com o uso. No banco fica só o hash do token.
- 5 senhas erradas seguidas bloqueiam o login daquele usuário/IP por alguns minutos.
- Administradores veem a **última atividade** de cada usuário, podem desativar, excluir, trocar senha e **desconectar** (encerrar as sessões).
- Só administradores mudam as configurações (menus padrão, banco, usuários, login). Nunca fica sem pelo menos um admin ativo.

**Login Microsoft (Entra ID):** em **Login Microsoft (SAML)**, ligue "Entrar com Microsoft" e siga os passos da tela:
no portal Azure, *Entra ID › Aplicativos empresariais › Novo aplicativo › Criar seu próprio aplicativo › Logon único › SAML*,
use o **Identificador (Entity ID)** e a **URL de resposta (ACS)** mostrados (ou envie o `metadata.xml`), e cole de volta a
**URL de Logon** e o **Certificado (Base64)**. Opções: domínios permitidos, criar o usuário no 1º login (papel padrão) ou só
aceitar quem já está cadastrado (login = e-mail). Atrás de proxy/HTTPS, preencha o **endereço público** do app.
Usa a biblioteca `@node-saml/node-saml` (já na imagem do container; fora dele, `npm install`).

**Grupos do Microsoft Entra ID → papel:** em **Login e acesso › Grupos do Entra ID**, informe os IDs de objeto dos grupos
de **administradores** e de **usuários**. No portal Azure, adicione ao app uma *declaração de grupo* (grupos atribuídos ao
aplicativo, atributo *ID do grupo*). O papel é **recalculado a cada login Microsoft**; quem não está em nenhum grupo pode
ser barrado. **Sincronização periódica** (opcional): com um App Registration (client secret, permissões de aplicativo
`GroupMember.Read.All` e `User.Read.All`), o servidor consulta o Microsoft Graph a cada N horas, cria os usuários dos
grupos, ajusta papéis e desativa quem saiu. Usuários com senha local nunca são alterados; se os grupos voltarem vazios
(erro de configuração), nada é desativado. **🔌 Testar** mostra o nome de cada grupo.

### 🔒 Edição simultânea (bloqueio do book)
Em **⚙️ Configurações › Acesso › Edição simultânea** (exige o login ligado):
- Quem abre um book que outra pessoa está editando vê **somente leitura**, com quem está editando, desde quando e a
  **última atividade** (ex.: "há 3 h"). A lista de books também mostra "🔒 Fulano editando".
- **Pedir para editar:** quem está com o book recebe um aviso para **liberar** ou **continuar editando**.
- Sem resposta no prazo (padrão **3 min**, configurável), quem pediu pode **assumir a edição**: o outro usuário é
  desconectado daquela sessão. O que ele digitou já estava salvo.
- Voltar para a lista de clientes, sair ou fechar a aba libera o book na hora; sem sinal do navegador por ~90 s, ele fica livre sozinho.
- **Vem desligada.** Sem ela, duas pessoas podem editar o mesmo book e **fica o que for salvo por último**, sem aviso.
- O servidor recusa salvar (HTTP 423) um book que está com outra pessoa, mesmo vindo de uma aba antiga.

### 🔒 Segurança do servidor
- Requisições que alteram dados (POST/PUT/DELETE) vindas de outro site são bloqueadas (checagem de `Origin`).
- Cabeçalhos `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` e `Permissions-Policy` em todas as respostas.
- Só as pastas públicas (`html/`, `css/`, `js/`, `assets/`) são servidas; segredos de cloud e a senha do Mongo nunca vão ao navegador.
- Ctrl+C / `docker stop` encerram com calma: o servidor para de aceitar conexões e fecha o banco.

As configurações valem para os próximos books; os books já criados não mudam.

### 📈 Comparativo mensal
O bloco **Comparativo mensal** compara o book com outro mês do mesmo cliente e área (padrão: o mês anterior, por
exemplo 10/2026 → 11/2026):
- **Ativar comparativo neste book:** liga ou desliga. Desligado, o bloco não aparece no book.
- **Métricas automáticas:** quantidade de itens de cada planilha (VMs, discos, redes…), valores dos indicadores e
  totais do Zabbix. Escolha quais entram (**☑ Tudo / ☐ Nenhum / Só as que mudaram**).
- **Onde / o que compara:** cada linha mostra o menu e a seção de onde vem o número e o que ele conta. Exemplos:
  "Linhas da planilha (por Hostname)" ou "Indicador Servidores".
- **O que entrou e saiu:** nas planilhas, a linha lista os itens que entraram e os que saíram em relação ao outro mês,
  por exemplo "2 novos: srv-d, srv-e · 1 saiu: srv-b". Para esconder essa lista, desmarque **Listar o que entrou e saiu**.
- **Campos adicionais:** contas próprias sobre qualquer planilha do book, calculadas no mês atual e no de comparação.
  Em **＋ Campo adicional**, escolha a planilha e a conta:

  | Conta | Exemplo |
  |---|---|
  | Quantidade de linhas | Quantos servidores tem a planilha "VMs" |
  | Linhas em que a coluna… (= ou contém) | Status = Desligado · SO contém Windows |
  | Soma da coluna | Total de Disco / Size in GBs (GB, TB e MB viram GB) |
  | Valores diferentes da coluna | Quantos compartimentos ou regiões diferentes |

  O nome é opcional (vazio = nome automático, ex.: "Status = Desligado"). Os campos ficam no bloco e passam para o
  próximo mês quando o book é copiado. Eles sempre aparecem, mesmo com as métricas automáticas desmarcadas: para tirar, remova o campo.
- **Linhas manuais:** para números que não estão nas planilhas (ex.: custo).
- **Estilo:** os mesmos 6 estilos e cores dos painéis, com totais no topo e separação por menu do book. Books antigos ficam no Clássico.
- **Exibição:** lista com a variação (▲ ▼ =) e, se quiser, gráfico (colunas ou barras) com os dois meses lado a lado.
  **Ordem da lista:** por prioridade (piorou → mudou → melhorou → igual, a maior mudança primeiro em cada um), maior mudança ou
  sequência das seções do book.
- **Cor da variação:** no **Automático**, o nome decide (alertas, chamados, falhas, custo… subir é ruim). Em cada métrica, campo
  adicional ou linha manual dá para escolher **Subir é bom**, **Subir é ruim** ou **Sem cor**; a escolha continua valendo depois de
  sincronizar e no book do mês seguinte. **↺ Cores automáticas** desfaz as escolhas das métricas.
- **Ocultar itens sem mudança** e **Não mostrar no book se nada mudou**, para os meses sem diferença.

Os números do outro mês ficam guardados no bloco; use **🔄 Atualizar dados** se aquele book mudar.

### Menu lateral e paleta recolhíveis
- **Menu lateral:** o botão `⇤` recolhe o menu e deixa só os ícones. Recolhido, um clique abre o menu completo por
  cima do editor; ao escolher uma seção ele volta aos ícones. Use `⇥` para fixar o menu expandido.
- **Blocos:** a paleta saiu da barra superior e fica à direita. O botão `⇥` / `⇤` alterna entre só ícones e expandida.
  Arrastar e clicar funcionam nos dois modos.
- A escolha fica salva no navegador.

### Menus e seções
- **＋ Novo menu** (rodapé da barra lateral) cria um grupo, por exemplo um cliente, uma cloud ou "Operações".
  Cada menu pode abrir um capítulo no book (página divisória) e ser ligado a um provedor de cloud.
- **＋ seção** dentro do menu cria uma nova página. Dê duplo-clique para renomear ou trocar o ícone.
- **Arraste** seções para reordenar ou mover entre menus, e arraste o cabeçalho do menu para reordenar menus.
- O botão `⋯` dá acesso a duplicar, ocultar do book, mover e excluir. Todas as exclusões podem ser desfeitas.

### Blocos (arrastar e soltar)
A paleta à direita tem **Título, Texto, Planilha, Imagem, Gráfico, Comparativo mensal, Indicadores, Relatório de capacidade, Destaque,
Grade (colunas), Divisor e Quebra de página**.
- **▦ Grade (colunas):** coloca blocos lado a lado. Escolha **1, 2 ou 3 por linha**; arraste a barra entre as colunas
  para mudar a largura (mínimo 15%; duplo clique iguala; com o foco na barra, ← → ajustam de 5 em 5). Em cada coluna,
  *＋ Adicionar bloco aqui* escolhe o tipo, ou arraste um bloco da paleta ou da própria seção (pela alça `⠿⠿`) para
  dentro dela. Cada bloco de dentro tem *no book*, ↑ ↓, ← → (muda de coluna), duplicar e excluir (com desfazer). Ao
  diminuir as colunas, os blocos das que saíram vão para a última. No PDF/HTML as colunas saem com as mesmas larguras
  (em tela de celular, uma embaixo da outra); no Word, como uma tabela. Gráficos ligados a uma planilha de dentro da
  grade, indicadores somados e o comparativo continuam funcionando, e a cópia para o mês seguinte trata os blocos de
  dentro como os da seção. Grade dentro de grade e quebra de página não entram numa coluna.
- **Gráfico:** colunas, barras, linha, pizza, rosca, **área**, **colunas empilhadas** (com o total no topo),
  **barras 100%** (participação de cada série), **colunas + linha** (a última série vira linha, com eixo próprio à
  direita: ex. chamados × SLA %), **medidor** (um semicírculo por rótulo, até 4; o máximo é configurável, e vazio
  vale 100 para % ou o maior valor arredondado), **treemap** (retângulos proporcionais) e **radar** (um eixo por
  rótulo, mínimo 3; ótimo para notas por pilar). Todos saem iguais na prévia, no HTML, no PDF e no Word. Os dados podem ser **manuais** (grade editável ou colados do
  Excel) ou **ligados a uma planilha do book**, agrupando por uma coluna e contando ou somando. Em *Separar em séries
  por*, outra coluna (ex.: mês, ambiente, severidade) vira uma série por valor, até 8 (as menores juntam em
  "Outros"), o que alimenta os empilhados, as barras 100%, colunas + linha, área e radar. Ligado, o gráfico
  se atualiza quando a planilha muda. Atalho: no menu `⋯` da planilha, use *Criar gráfico desta planilha*.
  As importações também podem gerar os gráficos de distribuição (SO, região e grupo) automaticamente.
- Arraste um bloco da paleta para a posição desejada, ou clique nele para adicionar no fim.
- Use a alça `⠿⠿` para reordenar. Soltar um bloco sobre uma seção da barra lateral move o bloco para lá. Arrastando perto
  da borda de cima ou de baixo, a tela rola sozinha.
- No **Gráfico** (De uma planilha do book) e nos campos adicionais do **Comparativo mensal**, só aparecem planilhas com
  dados; no comparativo, planilhas vazias nos dois meses não viram métrica.
- Imagens e planilhas podem ser soltas direto no canvas, e **Ctrl+V** de um print cria um bloco de imagem.
- Todos os blocos continuam editáveis depois de criados:
  - **Planilha:** cabeçalhos editáveis; o menu `▾` de cada coluna permite marcar como badge/status, ordenar, mover, inserir e remover. Enter desce para a próxima linha, e um bloco de células colado do Excel se espalha pela planilha. Também dá para arrastar linhas pelo `#`, filtrar, usar "Colar do Excel", importar arquivo e baixar como CSV.
  - **Texto:** negrito, itálico, listas, subtítulos e links.
  - O interruptor **"no book"** oculta um bloco sem apagá-lo.

### Importação de cloud (☁️ Importar cloud)
1. **Arquivo:** CSV, XLSX ou JSON. O provedor e o tipo de export são detectados automaticamente (RVTools incluso).
2. **Selecionar itens:** escolha o mapeamento (Servidores, Storage, Redes, Baseline ou Planilha original). Depois
   escolha **quais linhas** entram (**☑ Selecionar tudo / ☐ Nenhum**, filtro, marcar/desmarcar visíveis) e **quais colunas**
   (marcar, renomear, reordenar, badge).
3. **Destino:** uma seção existente ou nova. A planilha pode ser adicionada como nova, substituir a existente ou
   ter linhas acrescentadas. Também é possível gerar KPIs de resumo e separar em várias planilhas por coluna.
   A nota com a origem ("Fonte: …") vem **desligada**; marque para incluir.

### Exportar
**⬇ Exportar ▾** tem **👁 Pré-visualizar**, **PDF**, **Word** e **HTML**. A pré-visualização fica só nesse menu. No diálogo de exportação, escolha as seções e
use **👁 Pré-visualizar** para ver exatamente o que vai sair; o botão *Exportar* da pré-visualização volta ao diálogo.
- **PDF:** abre a impressão do navegador. Use "Salvar como PDF" e marque *Gráficos de fundo*. O layout segue o book
  de referência: A4 sem margem (sem data e URL do navegador), capa compacta no topo da 1ª página, faixa roxa no
  topo de cada página e capítulos começando em página nova. As páginas seguintes têm respiro no topo (abaixo da faixa)
  e no rodapé, então o conteúdo não fica mais sob a faixa. As fontes são Poppins + Consolas, e Trispace nos divisores.
- **Word (.docx):** layout em tabelas com cores sólidas e imagens embutidas (o HTML vai dentro do .docx e o Word converte ao abrir).
- **HTML:** arquivo único com o book.
- **Apresentação (HTML ou PowerPoint):** cada seção vira um slide de resumo (indicadores, barras, destaques e texto).
  Logo depois do resumo entram os **gráficos ocupando o slide**: os gráficos da mesma seção (ex.: *Servidores* →
  sistema operacional e região) **dividem o slide**, até 4 por slide (5 viram 3 + 2). Cada gráfico é redesenhado no
  formato do espaço que tem (barras mais grossas, letra maior, legenda da pizza embaixo quando estreito) em vez
  da faixa fina do book. Depois, **um slide por topologia** (de rede e
  livre, com camadas e ícones trocados) e as **imagens** em grade de até 4 por slide (mais que isso continua no slide
  seguinte, com *(1/2)*, *(2/2)*). Blocos dentro de uma *Grade* também entram. No PowerPoint os desenhos vão como
  imagem PNG em alta resolução, sem esticar (mantêm a proporção).
  **Painéis** (*Backup*, *Servidores / VMs*, *Object Storage*, *NAS / SAN*) aparecem com **os mesmos indicadores do
  book** (ex.: *Políticas configuradas*, *Contas*, *Agendamentos*), a distribuição por grupo/compartimento e o resumo;
  indicadores desligados no editor do painel também saem da apresentação. Dois painéis na mesma seção ganham um slide
  cada. **Incidentes, Melhorias e Próximos passos** (e *Recomendações*, *Plano de ação*, *Pendências*) têm os
  **itens listados**: até 10 linhas por slide, menos quando o texto é longo, para não encolher a letra (no máximo 3 slides; o resto fica no book), só as colunas preenchidas,
  com selo colorido em status, prioridade e severidade, e o número de itens no topo.
  **O que entra:** com *Apresentação* escolhida, o diálogo mostra **Conteúdo da apresentação**: ligue ou desligue
  *Resumo de cada seção*, *Resumo executivo*, *Agenda*, *Gráficos*, *Topologias* e *Imagens*. Em **Escolher um a
  um** aparecem todos os gráficos, topologias e blocos de imagem das seções marcadas, com o lugar de cada um, para
  tirar só alguns. Os tipos ligados ficam lembrados neste navegador; o "um a um" vale para aquela exportação. A
  pré-visualização usa as mesmas escolhas.

## Estrutura

```
package.json               npm run dev / npm test (opcionais: driver do MongoDB e @node-saml/node-saml)
server/
  index.js                 servidor HTTP: arquivos do app + API REST
  html-include.js          monta o index.html com as partes de html/
  auth/                    index.js (usuários, senhas, sessões, SAML), locks.js (bloqueio de edição), graph.js (grupos do Entra ID)
  logs.js                  logs HTTP, banco, app e auditoria (data/logs)
  trash.js                 lixeira com GUIDs (restaurar, cópia, substituir, prazo)
  book-history.js          versões de cada book (cópia automática, com nome, comparar, restaurar) e revisão (comentários)
  backup.js                backup/restauração (local, rede, FTP, OCI) e exclusão de banco
  storage/                 index.js (banco ativo + configurações), sqlite.js, mongo.js, common.js,
                           legacy-files.js (importa os dados antigos em arquivos)
  cloud/                   conectores: oci.js, aws.js, azure.js, gcp.js, zabbix.js, glpi.js, util.js
data/                      (criada ao rodar; fora do git) book-tecnico.sqlite, settings.json
Dockerfile, docker-compose.yml, .dockerignore   container do app + MongoDB
index.html                 esqueleto da página (marcadores @include)
html/                      partes da página: head, menu, header, editor, palette, preview, settings, layers, scripts
book-tecnico.html          versão montada (npm run build) para abrir sem servidor
assets/img/                logos e favicon
css/
  base/        variables.css (tema/cores), reset.css
  layout/      app-shell, sidebar, palette, panels (recolher menu/paleta), responsive
  components/  buttons, forms, modal, toast
  editor/      canvas, nav-screen, settings + um arquivo por tipo de bloco
  import/      import-wizard.css
  book/        book.css (visual do documento) e print.css (PDF)
js/
  core/        namespace, utils, charts (gráficos SVG), sanitize, events, persistence (IndexedDB), store (estado + operações),
               api (servidor ou navegador), url (?cliente&ano&mes&area), session (book aberto + cookie), zip,
               history (desfazer/refazer do editor), book-history (regras de versões e comentários, também usadas pelo servidor),
               book-diff (comparar duas versões)
  data/        providers, badges, logo, default-template, templates (InfraCloud, Network, Backup)
  ui/          modal, toast, dropdown/menu de contexto, dnd (arrastar e soltar)
  blocks/      registry.js + um módulo por tipo de bloco (chart.js = gráficos, compare.js = comparativo mensal, monitor.js = Zabbix)
  import/      file-reader, detect, wizard, zip-import (revisão em lote), cloud-sync (conexões + API), mappers/
  book/        renderer (HTML do book), preview, book-styles (gerado)
  export/      export-dialog, pdf, word, html, project-file
  editor/      nav-screen (Clientes › Ano › Books), settings (⚙️), sidebar, palette, panels (recolher), cover-form, canvas, router,
               versions-ui (🕘 histórico de versões), review-ui (💬 revisão)
  app.js       inicialização
tools/build-book-styles.js, tools/build-html.js, tools/test-server.js, tools/test-edge.js, tools/test-front.js, tools/test-support/fake-mongodb.js
tools/exemplo-zip/   arquivos de exemplo para testar a importação por ZIP (todas as clouds)
```

### Customizar
- **Cores e fontes:** `css/base/variables.css`. O visual do documento fica em `css/book/book.css`.
  Depois de editar `css/book/*.css`, rode `node tools/build-book-styles.js` para atualizar o CSS embutido no export HTML.
- **Novo tipo de bloco:** crie `js/blocks/<tipo>.js` com `BT.blocks.register(...)` (o contrato está documentado
  em `js/blocks/registry.js`) e inclua o `<script>` em `html/scripts.html`. A paleta, o book e o Word passam a usá-lo automaticamente.
- **Novo mapeamento de import:** crie `js/import/mappers/<nome>.js` seguindo `servers.js` e inclua o `<script>` em `html/scripts.html`.
- **Novo template embutido:** adicione em `js/data/templates.js` (ou use *Salvar como template* no app).
- **Novo conector de cloud:** crie `server/cloud/<nome>.js` com `test()` e `pull()` e registre em `server/cloud/index.js`.

## Limitações conhecidas
- O container foi preparado (Dockerfile e compose), mas não foi construído aqui. O comando que ele roda foi testado direto no Node 22.
- O MongoDB foi testado com um driver simulado em memória (`npm test`); ainda não contra um MongoDB real.
- O SAML foi testado com respostas assinadas por um certificado de teste (simulando o Entra ID); ainda não contra um tenant real.
- A sincronização com o Microsoft Graph foi testada com respostas simuladas.
- Backup em pasta/caminho de rede foi testado; **FTP e bucket da OCI ainda não foram testados** contra servidores reais (use 🔌 Testar destino).
- O `docker-compose.yml` com usuário/senha do MongoDB não foi executado aqui (sem Docker nesta máquina).
- Os conectores de cloud foram testados só com respostas simuladas.
