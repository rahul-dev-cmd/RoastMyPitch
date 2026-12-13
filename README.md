# RoastMyPitch

> Top 5 / 100+ teams - AGENTATHONX Hackathon

An AI-powered startup pitch evaluator where your idea gets torn apart and defended by three specialized AI agents in a live debate.

## What Is RoastMyPitch?

Most feedback tools give you one perspective. RoastMyPitch gives you three, simultaneously, in real time.

You submit your startup idea. Three AI agents immediately go to work:

- Devil's Advocate - attacks your idea, finds every weakness and market risk
- Supporter - defends your idea, surfaces opportunities and growth angles
- Analyst - synthesizes both sides into a final fundability verdict

The result is a multi-perspective evaluation that mirrors what actually happens in an investor meeting.

## Features

- Live multi-agent debate via SSE streaming
- LangGraph orchestration with memory and turn management
- Fundability score from the Analyst agent
- Auth and history backed by SQLite

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite 6, Tailwind CSS 4, Motion |
| Backend | FastAPI, Uvicorn, Pydantic |
| AI / Agents | LangGraph, NVIDIA NIM API (`nvidia/nemotron-3.5-lightning-30b-a3b`) |
| Database | SQLite |
| Streaming | Server-Sent Events (SSE) |

## Run Locally

### Prerequisites

- Python 3.10+
- Node.js 18+
- An NVIDIA NIM API key (from build.nvidia.com)

### Backend

```bash
cd backend
pip install -r requirements.txt
```

Create a `.env` file inside `backend/`:

```env
NVIDIA_API_KEY=your_nvidia_api_key_here
```

Start the server:

```bash
uvicorn main:app --reload
```

Backend runs at `http://localhost:8000`

### Frontend

```bash
npm install
npm run dev
```

Frontend runs at `http://localhost:3000`

## Project Structure

```text
RoastMyPitch/
|-- backend/
|   |-- main.py
|   |-- graph.py
|   |-- auth_db.py
|   |-- requirements.txt
|   `-- .env
|-- src/
|   |-- App.tsx
|   `-- utils/
|       `-- debate.ts
|-- vite.config.ts
`-- README.md
```

## Environment Variables

| Variable | Location | Description |
|---|---|---|
| `NVIDIA_API_KEY` | `backend/.env` | Your NVIDIA NIM API key |
| `NVIDIA_MODEL` | `backend/.env` | Optional model override (default: `nvidia/nemotron-3.5-lightning-30b-a3b`) |


