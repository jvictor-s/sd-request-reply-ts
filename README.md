# Protocolo Request-Reply (Coulouris, cap. 5.2) — TypeScript

Implementação didática do protocolo **Request-Reply** em TypeScript sobre **UDP**, baseada no modelo apresentado por Coulouris et al. em *Sistemas Distribuídos* (capítulo 5, item 5.2 — *Request-reply protocol*).

O objetivo é evidenciar as três primitivas do protocolo (`doOperation`, `getRequest`, `sendReply`), o formato das mensagens e o tratamento de falhas típicas de comunicação via UDP (perda de mensagens, duplicatas e timeouts).

## Visão geral

O protocolo Request-Reply é um padrão de comunicação síncrona entre processos distribuídos:

1. O **cliente** envia uma mensagem de requisição e bloqueia aguardando a resposta.
2. O **servidor** recebe a requisição, executa a operação solicitada e envia uma resposta.
3. Como o transporte usado (UDP) não garante entrega nem ordenação, o protocolo trata **timeouts**, **retransmissões** e **mensagens duplicadas**.

## Estrutura do projeto

```text
request-reply-ts/
  src/
    message.ts        # Formato das mensagens + encode/decode
    udp-transport.ts  # Transporte UDP (send/receive com timeout)
    client.ts         # Lado cliente: doOperation
    server.ts         # Lado servidor: getRequest + sendReply + histórico
    demo-server.ts    # Servidor de demonstração
    demo-client.ts    # Cliente de demonstração
    index.ts          # Exportações públicas
  package.json
  tsconfig.json
  README.md
```

## Formato das mensagens

Conforme o item 5.2, as mensagens carregam os campos necessários para identificar a operação e casar requisições com respostas.


## Documentação dos métodos

### `src/message.ts`

#### `encode(msg: RRMessage): Buffer`
- **O que faz:** serializa uma mensagem `Request` ou `Reply` para bytes.
- **Como faz:** converte o objeto para JSON (`JSON.stringify`) e cria um `Buffer` em UTF-8. O buffer resultante é o payload enviado pelo UDP.

#### `decode(data: Buffer): RRMessage`
- **O que faz:** desserializa bytes recebidos em uma mensagem do protocolo.
- **Como faz:** converte o `Buffer` para string UTF-8 e aplica `JSON.parse`. Lança erro se o conteúdo não for JSON válido (o chamador trata mensagens malformadas).

#### `isValidMessage(msg: unknown): msg is RRMessage`
- **O que faz:** valida se um objeto possui o formato mínimo esperado pelo protocolo.
- **Como faz:** verifica o `messageType` e a presença/tipo dos campos obrigatórios (`requestId`, `objectReference`, `methodId`, `arguments` para Request; `requestId` para Reply). Evita processar datagramas inválidos.

### `src/udp-transport.ts`

#### `bind(port: number, host = "0.0.0.0"): Promise<void>`
- **O que faz:** associa o socket UDP a uma porta/host locais.
- **Como faz:** cria/usa um socket `dgram` UDP IPv4 e chama `socket.bind`. No cliente, usa-se porta `0` (efêmera) para receber replies.

#### `send(data: Buffer, to: Address): Promise<void>`
- **O que faz:** envia um datagrama UDP para o endereço remoto.
- **Como faz:** chama `socket.send` com o buffer, porta e host de destino. A entrega não é garantida (característica do UDP) — por isso o protocolo precisa de timeout/retransmissão.

#### `receive(timeoutMs?: number): Promise<{ data: Buffer; from: Address }>`
- **O que faz:** aguarda a chegada de um datagrama; opcionalmente com timeout.
- **Como faz:** registra listeners de `message` e `error` no socket. Se `timeoutMs` é informado, inicia um temporizador; ao expirar, remove os listeners e rejeita com `Error("TIMEOUT")`. Esse timeout é o mecanismo que permite ao cliente detectar perda de request/reply e retransmitir.

#### `address(): Address`
- **O que faz:** retorna o endereço local (host/porta) do socket.
- **Como faz:** lê `socket.address()` do dgram, útil quando a porta foi escolhida pelo SO.

#### `close(): Promise<void>`
- **O que faz:** fecha o socket UDP e libera a porta.
- **Como faz:** chama `socket.close()` e trata o caso de socket já fechado.

### `src/client.ts` — `RequestReplyClient`

#### `constructor(timeoutMs = 2000, maxRetries = 3, clientId?)`
- **O que faz:** configura o cliente.
- **Como faz:** armazena o tempo máximo de espera por reply (`timeoutMs`), o número máximo de tentativas (`maxRetries`) e um `clientId` (gerado aleatoriamente se não informado) usado para compor `requestId`s únicos.

#### `init(): Promise<void>`
- **O que faz:** inicializa o socket do cliente.
- **Como faz:** faz `bind(0)` no transporte para obter uma porta efêmera e marca o cliente como inicializado. É idempotente.

#### `doOperation(remote, objectReference, methodId, args): Promise<unknown>`  *(primitiva do 5.2)*
- **O que faz:** invoca uma operação remota no servidor e devolve o resultado (semântica de chamada remota síncrona).
- **Como faz:**
  1. Garante que o socket está inicializado.
  2. Monta uma `RequestMessage` com `requestId` único (`clientId:sequência`), `objectReference`, `methodId` e `arguments`.
  3. Serializa a mensagem com `encode`.
  4. Envia o datagrama ao servidor (`send`).
  5. Aguarda uma `Reply` chamando `receive(timeoutMs)`. Ao receber um datagrama, decodifica/valida e **descarta** mensagens que não são Reply ou cujo `requestId` não corresponde ao pedido atual (replies atrasadas/duplicadas).
  6. Se a reply correspondente chega: retorna `result` ou lança erro se `error` estiver presente.
  7. Se ocorre `TIMEOUT` e ainda há tentativas: **retransmite a mesma requisição** (mesmo `requestId`), permitindo que o servidor detecte duplicata e reenviar a resposta sem reexecutar.
  8. Se esgotar as tentativas, lança erro indicando falha de omissão.

#### `close(): Promise<void>`
- **O que faz:** encerra o cliente.
- **Como faz:** fecha o socket UDP via transporte.

### `src/server.ts` — `RequestReplyServer`

#### `constructor(handler: Handler, historyLimit = 1000)`
- **O que faz:** configura o servidor.
- **Como faz:** guarda a função `handler` (que executa a operação da aplicação) e o limite do histórico de replies. O histórico é um `Map` indexado por `host:porta:requestId`.

#### `bind(port, host = "0.0.0.0"): Promise<void>`
- **O que faz:** coloca o servidor em escuta.
- **Como faz:** faz `bind` do transporte na porta/host informados e registra no console o endereço.

#### `getRequest(): Promise<{ request, from } | null>`  *(primitiva do 5.2)*
- **O que faz:** obtém a próxima requisição de cliente a ser processada.
- **Como faz:**
  1. Bloqueia em `receive()` até chegar um datagrama UDP.
  2. Decodifica a mensagem; se for malformada ou inválida, ignora e retorna `null`.
  3. Se não for uma `Request`, ignora e retorna `null`.
  4. Monta a chave de histórico (`cliente + requestId`) e verifica se já existe entrada:
     - **Duplicata detectada:** reenvia a reply armazenada para o remetente (`send`) e retorna `null` (a operação **não** é reexecutada). Isso trata retransmissões do cliente causadas por perda da reply anterior.
     - **Requisição nova:** retorna `{ request, from }` para a aplicação processar.

#### `sendReply(request, from, result?, error?): Promise<void>`  *(primitiva do 5.2)*
- **O que faz:** envia a resposta de uma requisição ao cliente.
- **Como faz:**
  1. Monta uma `ReplyMessage` com o **mesmo `requestId`** da requisição.
  2. Armazena a reply no histórico (para suportar reenvio em caso de duplicata/retransmissão).
  3. Serializa e envia o datagrama ao endereço do cliente.
  4. Registra no console o envio (ok/erro).

#### `serve(): Promise<void>`
- **O que faz:** loop principal do servidor.
- **Como faz:** repete indefinidamente: chama `getRequest()`; se receber uma requisição nova, chama o `handler` da aplicação com `methodId` e `arguments`; envia o resultado com `sendReply` (ou o erro, se o handler lançar exceção). Duplicatas são resolvidas internamente por `getRequest()`.

#### `close(): Promise<void>`
- **O que faz:** encerra o servidor.
- **Como faz:** fecha o socket UDP.

## Como testar

### Pré-requisitos
- Node.js 18+ (recomendado 20+)
- npm

### Instalação

```bash
npm install
```

### Configurar .env

O arquivo .env.example, renomeiou para .env

### Execução (dois terminais)

**Terminal 1 — servidor:**
```bash
npm run server
```
Saída esperada (exemplo):
```text
[server] listening on 0.0.0.0:5000
[server] aguardando requisições...
```

**Terminal 2 — cliente:**
```bash
npm run client
```
Saída esperada (exemplo):
```text
[client] enviando requisições para 127.0.0.1:5000
add(2, 3) => 5
upper('hello coulouris') => HELLO COULOURIS
now() => 2026-...
echo({a:1,b:[2,3]}) => { a: 1, b: [ 2, 3 ] }
missing() => erro esperado: Remote error: Método desconhecido: missing
[client] finalizado
```

No terminal do servidor você verá o log de cada request/reply.

### Teste manual rápido (opcional)

Você pode alterar host/porta:
```bash
npm run server            # usa PORT=5000 por padrão
npm run client -- 127.0.0.1 5000
```

### Simulando timeout/retransmissão

O cliente possui `timeoutMs` e `maxRetries` (padrão: 2000ms, 3 tentativas). Para observar o comportamento de timeout:
- Inicie o cliente **sem** iniciar o servidor: ele tentará 3 vezes e encerrará com erro de ausência de reply.
- Ou use o método `slow` do demo server com um atraso maior que o timeout do cliente (ex.: chame `doOperation` para `slow` com `5000` ms) para forçar retransmissões.

Exemplo (trecho) para testar timeout:
```ts
// timeout de 500ms, 3 tentativas; servidor demora 2000ms -> causa timeout
const client = new RequestReplyClient(500, 3);
await client.init();
await client.doOperation({ host: "127.0.0.1", port: 5000 }, "utilService", "slow", [2000]);
```

### Build (TypeScript -> JavaScript)

```bash
npm run build
```
Os arquivos compilados serão gerados em `dist/`.

## Observações e limitações (didáticas)

- **Transporte UDP:** não confiável por natureza; o protocolo compensa com timeout, retransmissão e detecção de duplicatas (conforme 5.2).
- **Histórico em memória:** o servidor guarda replies em um `Map` com limite (`historyLimit`). Em um sistema real, seria necessário política de expiração/limpeza mais robusta.
- **Semântica "at-least-once" controlada:** a retransmissão pode entregar a mesma requisição mais de uma vez, mas o histórico evita reexecução, aproximando semântica *at-most-once* para operações não idempotentes.
- **Serialização JSON:** usada por simplicidade; o livro discute marshalling de forma mais geral.
- **Sem ACK separado (RRA):** a implementação usa o modelo básico request-reply; não implementa mensagem de acknowledgement separada.

## Referência

COULOURIS, George; DOLLIMORE, Jean; KINDBERG, Tim; BLAIR, Gordon. *Sistemas Distribuídos: conceitos e projeto*. 5. ed. Bookman. Cap. 5, seção 5.2 (Request-reply protocol).
