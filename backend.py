from pathlib import Path
from typing import List

from fastapi import FastAPI, HTTPException
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
from langchain_groq import ChatGroq
from pydantic import BaseModel

import config
from prompt import SYSTEM_PROMPT_TEMPLATE
from rag_core import RagPipeline

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(title="MediPulse AI Assistance", debug=True)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

# ------ Initialize RAG Pipeline (Without Blocking Ingestion Loop) ------
print("Connecting to Rag Pipeline...")
rag_pipeline = RagPipeline()

# ------ LLM Architecture ------
try:
    llm = ChatGroq(
        model=config.Groq_model,
        api_key=config.Groq_api_key,
        max_tokens=1024,
        temperature=0.2,
    )
except Exception as e:
    print(f"Error in LLM Architecture: {e}")


# ------ Pydantic Models ------
class Message(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    query: str
    history: List[Message] = []


@app.get("/health")
async def health_check():
    return {"status": "Active", "message": "Backend is running successfully!"}


@app.get("/ui", include_in_schema=False)
async def serve_ui():
    index_file = STATIC_DIR / "index.html"
    if not index_file.exists():
        raise HTTPException(status_code=404, detail="static/index.html not found")
    return FileResponse(index_file)


@app.get("/", include_in_schema=False)
async def read_root():
    index_file = STATIC_DIR / "index.html"
    if index_file.exists():
        return FileResponse(index_file)
    return {"status": "Active", "message": "Backend is running successfully!"}


# ------ Chat Endpoint ------
@app.post("/chat")
async def chat_endpoint(request: ChatRequest):
    try:
        user_query = request.query
        chat_history = request.history

        relevant_docs = await run_in_threadpool(
            rag_pipeline.hybrid_search, user_query, top_k=3
        )
        context_text = "\n\n".join(relevant_docs)

        system_prompt = SYSTEM_PROMPT_TEMPLATE.format(context_text=context_text)

        message_to_send = [SystemMessage(content=system_prompt)]

        for msg in chat_history:
            if msg.role == "user":
                message_to_send.append(HumanMessage(content=msg.content))
            else:
                message_to_send.append(AIMessage(content=msg.content))

        message_to_send.append(HumanMessage(content=user_query))

        async def generate():
            async for chunk in llm.astream(message_to_send):
                if chunk.content:
                    yield chunk.content

        return StreamingResponse(generate(), media_type="text/plain")

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))