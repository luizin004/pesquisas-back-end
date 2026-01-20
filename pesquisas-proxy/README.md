# Pesquisas Proxy

Proxy Node.js focado na página `/pesquisas`. Consolida chamadas para SerpAPI, Exa.ai e OpenAI e expõe endpoints REST consumidos pelo frontend.

## ✨ Endpoints
| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/health` | Status do serviço |
| `GET` | `/api/serpapi/search` | Proxy direto para SerpAPI (usa query params) |
| `POST` | `/api/exa/search` | Consulta Exa.ai |
| `POST` | `/api/ai/search` | Orquestra Exa/Google + OpenAI (resposta textual) |
| `POST` | `/api/google-ai/search` | Busca leads locais (Google Maps + OpenAI) |

## ⚙️ Variáveis de Ambiente
Crie um `.env` com:
```
PORT=3002
PROXY_ALLOWED_ORIGINS=http://localhost:3000
OPENAI_API_KEY=sk-...
SERPAPI_KEY=...
EXA_API_KEY=...
```

## 🚀 Rodando Localmente
```
npm install
npm run dev
```
O serviço inicia em `http://localhost:3002` (usa `PORT` se definido).

## ☁️ Deploy no Railway
1. Aponte o Railway para esta pasta (ou repo separado).
2. Configure as mesmas variáveis de ambiente no painel.
3. Mantenha o comando de start `node server.js`.
4. Atualize o frontend para usar a URL pública retornada pelo Railway.

## 📁 Estrutura
```
services/pesquisas-proxy/
├─ server.js
├─ package.json
└─ README.md
```
