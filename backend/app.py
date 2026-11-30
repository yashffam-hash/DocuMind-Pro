import os
from pathlib import Path

# ---------------- TELEMETRY OFF (MUST BE BEFORE OTHER IMPORTS) ----------------
os.environ["ANONYMIZED_TELEMETRY"] = "False"
os.environ["CHROMA_TELEMETRY_ENABLED"] = "False"

from flask import Flask, request, jsonify, send_from_directory, Response, stream_with_context
import uuid
import shutil
import time
import threading
import json
import re
import logging
import pdfplumber
from dotenv import load_dotenv
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_community.vectorstores import Chroma
from langchain_core.documents import Document
from groq import Groq

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# ---------------- ABSOLUTE PATHS ----------------
BASE_DIR = Path(__file__).resolve().parent.parent 
load_dotenv(BASE_DIR / '.env')

GROQ_API_KEY = os.getenv("GROQ_API_KEY")
if not GROQ_API_KEY:
    logger.error("GROQ_API_KEY missing! Check your .env file.")
    raise ValueError("GROQ_API_KEY missing!")

client = Groq(api_key=GROQ_API_KEY)

app = Flask(__name__, static_folder=str(BASE_DIR / 'frontend'), static_url_path='')
app.config['SEND_FILE_MAX_AGE_DEFAULT'] = 0
app.config['MAX_CONTENT_LENGTH'] = 50 * 1024 * 1024

# ---------------- RENDER DISK FIX ----------------
if os.getenv('RENDER'):
    DATABASE_FOLDER = '/var/data'
else:
    DATABASE_FOLDER = str(BASE_DIR / 'database')

os.makedirs(DATABASE_FOLDER, exist_ok=True)
SESSIONS_FILE = os.path.join(DATABASE_FOLDER, 'chat_sessions.json')
UPLOAD_FOLDER = os.path.join(DATABASE_FOLDER, 'uploaded_pdfs')
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

_sessions_lock = threading.Lock()

# ---------------- EMBEDDINGS ----------------
logger.info("Loading Embedding Model...")
embeddings = HuggingFaceEmbeddings(
    model_name="sentence-transformers/all-MiniLM-L6-v2",
    model_kwargs={"device": "cpu"}
)
logger.info("Embedding Model Loaded.")

# ---------------- HELPERS ----------------
def load_json(path, default):
    if os.path.exists(path):
        try:
            with open(path, 'r') as f: return json.load(f)
        except: return default
    return default

def save_json(path, data):
    tmp = path + '.tmp'
    with open(tmp, 'w') as f: json.dump(data, f)
    os.replace(tmp, path)

chat_sessions = load_json(SESSIONS_FILE, {})
upload_progress = {}

# ---------------- ROUTES ----------------
@app.route('/')
def home(): 
    return send_from_directory(str(BASE_DIR / 'frontend'), 'index.html')

@app.route('/progress/<session_id>', methods=['GET'])
def get_progress(session_id):
    return jsonify({"status": upload_progress.get(session_id, {"text": "Waiting...", "percent": 0})})

@app.route('/upload', methods=['POST'])
def upload_file():
    if 'files' not in request.files: return jsonify({"error": "No files uploaded"}), 400
    files = request.files.getlist('files')
    
    session_id = request.form.get('session_id') or str(uuid.uuid4())
    with _sessions_lock:
        chat_sessions[session_id] = {"files": [], "created_at": time.time(), "history": []}
        save_json(SESSIONS_FILE, chat_sessions)

    chroma_path = os.path.join(DATABASE_FOLDER, f"chroma_db_{session_id}")
    if os.path.exists(chroma_path): shutil.rmtree(chroma_path, ignore_errors=True)

    all_docs = []
    total_files = len(files)

    for idx, file in enumerate(files):
        if not file.filename.lower().endswith('.pdf'): return jsonify({"error": "Only PDFs allowed!"}), 400
        
        save_path = os.path.join(UPLOAD_FOLDER, f"{session_id}_{idx}.pdf")
        file.save(save_path)
        upload_progress[session_id] = {"text": f"Reading {file.filename}...", "percent": 5 + int((idx/total_files)*20)}

        try:
            with pdfplumber.open(save_path) as pdf:
                for i, page in enumerate(pdf.pages):
                    page_text = page.extract_text()
                    if not page_text or len(page_text.strip()) < 10:
                        continue
                    
                    chunks = RecursiveCharacterTextSplitter(chunk_size=500, chunk_overlap=50).split_text(page_text)
                    for c in chunks:
                        all_docs.append(Document(
                            page_content=c, 
                            metadata={"file_name": file.filename, "page": i + 1}
                        ))
                
            with _sessions_lock:
                chat_sessions[session_id]["files"].append(file.filename)
                save_json(SESSIONS_FILE, chat_sessions)
        except Exception as e:
            logger.error(f"Error processing {file.filename}: {e}")
            continue

    if not all_docs: return jsonify({"error": "Could not extract text from any PDF."}), 400

    upload_progress[session_id] = {"text": "Building AI Memory...", "percent": 90}
    Chroma.from_documents(documents=all_docs, embedding=embeddings, persist_directory=chroma_path, collection_name="documind_collection")
    upload_progress[session_id] = {"text": "Ready!", "percent": 100}

    display_name = files[0].filename if len(files) == 1 else f"{len(files)} PDFs"
    return jsonify({"session_id": session_id, "file_name": display_name, "files_list": chat_sessions[session_id]["files"]})

@app.route('/chat_stream', methods=['POST'])
def chat_stream():
    data = request.json or {}
    session_id = data.get('session_id')
    user_query = (data.get('prompt') or '').strip()
    selected_file = data.get('selected_file', 'all')
    
    if not session_id or not user_query: return jsonify({"error": "Missing data"}), 400

    try:
        chroma_path = os.path.join(DATABASE_FOLDER, f"chroma_db_{session_id}")
        if not os.path.exists(chroma_path): return jsonify({"error": "PDF not found"}), 400

        vectorstore = Chroma(persist_directory=chroma_path, collection_name="documind_collection", embedding_function=embeddings)
        
        search_kwargs = {"k": 10}
        if selected_file != 'all':
            search_kwargs["filter"] = {"file_name": selected_file}
            
        retriever = vectorstore.as_retriever(search_kwargs=search_kwargs)
        source_docs = retriever.invoke(user_query)
        
        context = "\n\n".join([f"[Page {doc.metadata.get('page', '?')}] {doc.page_content}" for doc in source_docs])

        def generate():
            full_answer = ""
            try:
                with _sessions_lock:
                    past_history = chat_sessions.get(session_id, {}).get("history", [])

                messages = [
                    {"role": "system", "content": "You are a strict document assistant. Answer using ONLY the context. Format tables in Markdown. CRITICAL CITATION RULES:\n1. You MUST cite pages using square brackets exactly like this: [Page X].\n2. NEVER use parentheses (Page X) or full-width brackets 【Page X】.\n3. NEVER output [Page ?]. You MUST use the actual integer page numbers provided in the context.\n4. Do NOT write 'Page X' in plain text outside the bracket format."}
                ]
                
                for h in past_history[-10:]:
                    messages.append({"role": "user" if h["role"] == "user" else "assistant", "content": h["text"]})
                
                messages.append({"role": "user", "content": f"Context:\n{context}\n\nQuestion: {user_query}"})

                stream = client.chat.completions.create(
                    messages=messages,
                    model="openai/gpt-oss-120b", 
                    temperature=0.1,
                    max_tokens=2048,
                    stream=True
                )
                
                for chunk in stream:
                    if chunk.choices and chunk.choices[0].delta.content:
                        token = chunk.choices[0].delta.content
                        full_answer += token
                        yield f"data: {json.dumps({'token': token})}\n\n"
                
                if full_answer.strip():
                    with _sessions_lock:
                        if "history" not in chat_sessions[session_id]:
                            chat_sessions[session_id]["history"] = []
                        chat_sessions[session_id]["history"].append({"role": "user", "text": user_query})
                        chat_sessions[session_id]["history"].append({"role": "ai", "text": full_answer})
                        save_json(SESSIONS_FILE, chat_sessions) 
                
                cited_pages = re.findall(r'\[Page\s*(\d+)\]', full_answer)
                sources = []
                
                for p in dict.fromkeys(cited_pages):
                    text_val = "Source text not available."
                    try:
                        if selected_file != 'all':
                            results = vectorstore.get(where={"$and": [{"page": int(p)}, {"file_name": selected_file}]})
                        else:
                            results = vectorstore.get(where={"page": int(p)})
                        
                        if results and results.get('documents'):
                            text_val = "\n\n".join(results['documents'])
                    except Exception as ex:
                        logger.error(f"Error fetching page {p} from ChromaDB: {ex}")
                        
                    sources.append({
                        "page": f"[Page {p}]",
                        "text": text_val
                    })
                
                yield f"data: {json.dumps({'sources': sources})}\n\n"
                yield "data: [DONE]\n\n"
            except Exception as e:
                logger.error(f"Groq API Error: {e}")
                yield f"data: {json.dumps({'error': str(e)})}\n\n"

        return Response(stream_with_context(generate()), mimetype='text/event-stream')
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/delete_session', methods=['POST'])
def delete_session():
    data = request.json or {}
    session_id = data.get('session_id')
    
    with _sessions_lock:
        if session_id in chat_sessions:
            del chat_sessions[session_id]
            save_json(SESSIONS_FILE, chat_sessions)
            
    chroma_path = os.path.join(DATABASE_FOLDER, f"chroma_db_{session_id}")
    if os.path.exists(chroma_path): shutil.rmtree(chroma_path, ignore_errors=True)
    
    for f in os.listdir(UPLOAD_FOLDER):
        if f.startswith(f"{session_id}_"):
            try: os.remove(os.path.join(UPLOAD_FOLDER, f))
            except: pass
            
    return jsonify({"message": "Deleted"})

if __name__ == '__main__':
    port = int(os.getenv('PORT', 5000))
    app.run(host='0.0.0.0', debug=False, port=port)