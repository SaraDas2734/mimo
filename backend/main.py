from starlette.concurrency import run_in_threadpool

import os
import logging
import httpx
import json
from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID, uuid4
from threading import Lock

from dotenv import load_dotenv
from google import genai
from google.genai import types

from fastapi import (
    FastAPI,
    File,
    HTTPException,
    UploadFile,
    Form,
    Query,
    BackgroundTasks,
)
from fastapi.responses import FileResponse, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from voice_routing import voice_options
from frontend_delivery import frontend_directory, register_frontend
from gemini_recovery import generate_with_recovery

from ai_features import router as ai_router, suggest_material_topics, SuggestTopicsRequest, syllabus_file_path, extract_syllabus
from smart_study_guide import router as study_guide_router

# ==========================================
# ENVIRONMENT
# ==========================================

load_dotenv()

app = FastAPI(title="mimo API")
app.include_router(ai_router)
app.include_router(study_guide_router)



# ==========================================
# FILE STORAGE
# ==========================================

from user_workspace import uploads as UPLOAD_DIR


def metadata_path(subject_folder: Path) -> Path:
    return subject_folder / "materials.json"


def load_materials(subject_folder: Path) -> list:
    path = metadata_path(subject_folder)

    if not path.exists():
        return []

    with path.open("r", encoding="utf-8") as file:
        return json.load(file)


def save_materials(subject_folder: Path, materials: list):
    path = metadata_path(subject_folder)

    with path.open("w", encoding="utf-8") as file:
        json.dump(materials, file, indent=2)


MAX_FILE_SIZE = 20 * 1024 * 1024

ALLOWED_TYPES = {
    ".pdf": {"application/pdf"},
    ".pptx": {
        "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    },
    ".docx": {
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    },
    ".png": {"image/png"},
    ".jpg": {"image/jpeg"},
    ".jpeg": {"image/jpeg"},
    ".txt": {"text/plain", "application/octet-stream"},
    ".md": {
        "text/markdown",
        "text/plain",
        "application/octet-stream",
    },
}


# ==========================================
# AUTOMATIC TOPIC MAPPING
# ==========================================

_mapping_lock = Lock()

def _update_mapping_state(folder: Path, file_id: str, **changes):
    with _mapping_lock:
        items = load_materials(folder)
        for item in items:
            if item.get("file_id") == file_id:
                item.update(changes)
                save_materials(folder, items)
                return

def _auto_map_file(subject_id: str, file_id: str):
    folder = UPLOAD_DIR / subject_id
    with _mapping_lock:
        items = load_materials(folder)
        item = next((m for m in items if m.get("file_id") == file_id), None)
        if not item or item.get("category") not in ("study", "pyq"):
            return
        # Manual corrections and previous successful mappings must not be overwritten.
        if item.get("mapping_status") in ("manual", "mapped"):
            return
        if item.get("topics"):
            item["mapping_status"] = "manual"
            save_materials(folder, items)
            return
        item["mapping_status"] = "mapping"
        item["mapping_error"] = None
        save_materials(folder, items)
    try:
        if not syllabus_file_path(subject_id).is_file():
            _update_mapping_state(folder, file_id, mapping_status="waiting_syllabus")
            return
        result = suggest_material_topics(subject_id, SuggestTopicsRequest(file_id=file_id))
        topics = result.get("suggested_topics", [])
        with _mapping_lock:
            items = load_materials(folder)
            for item in items:
                if item.get("file_id") == file_id:
                    # A user may have edited the mapping while the AI was running.
                    if item.get("mapping_status") == "manual" or item.get("topics"):
                        return
                    item["topics"] = topics
                    item["mapping_status"] = "mapped" if topics else "needs_review"
                    item["mapping_error"] = None
                    item["mapping_evidence"] = result.get("evidence", {})
                    save_materials(folder, items)
                    return
    except Exception as exc:
        print("Auto mapping failed:", repr(exc), flush=True)
        _update_mapping_state(folder, file_id, mapping_status="failed", mapping_error="Automatic mapping failed. Review topics to correct it.")

def _map_pending_files(subject_id: str):
    folder = UPLOAD_DIR / subject_id
    if not folder.exists():
        return
    for item in load_materials(folder):
        if item.get("category", "study") not in ("study", "pyq"):
            continue
        if item.get("topics") or item.get("mapping_status") in ("manual", "mapped", "mapping", "needs_review"):
            continue
        _auto_map_file(subject_id, item["file_id"])

@app.post("/subjects/{subject_id}/materials/auto-map-pending")
def auto_map_pending(subject_id: UUID, background_tasks: BackgroundTasks):
    if not syllabus_file_path(str(subject_id)).is_file():
        return {"status": "waiting_syllabus"}
    background_tasks.add_task(_map_pending_files, str(subject_id))
    return {"status": "scheduled"}

# ==========================================
# HOME & HEALTH
# ==========================================

@app.get("/")
def home():
    frontend = frontend_directory()
    if frontend is not None:
        return FileResponse(frontend / 'index.html', headers={'Cache-Control': 'no-cache'})
    return {
        "message": "Welcome to mimo!",
        "status": "Backend is running",
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "app": "mimo",
        "revision": os.getenv('RENDER_GIT_COMMIT', 'local'),
    }


# ==========================================
# UPLOAD MATERIALS
# ==========================================

@app.post("/subjects/{subject_id}/materials")
async def upload_material(
    subject_id: UUID,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    category: str = Form("study"),
):
    if category not in {"study", "pyq", "syllabus"}:
        raise HTTPException(400, "Invalid material category")

    original_name = Path(file.filename or "").name
    extension = Path(original_name).suffix.lower()

    if extension not in ALLOWED_TYPES:
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type",
        )

    if file.content_type not in ALLOWED_TYPES[extension]:
        raise HTTPException(
            status_code=400,
            detail="File type does not match its extension",
        )

    subject_folder = UPLOAD_DIR / str(subject_id)
    subject_folder.mkdir(parents=True, exist_ok=True)

    file_id = str(uuid4())
    stored_name = f"{file_id}{extension}"
    file_path = subject_folder / stored_name

    total_size = 0

    try:
        with file_path.open("wb") as destination:
            while chunk := await file.read(1024 * 1024):
                total_size += len(chunk)

                if total_size > MAX_FILE_SIZE:
                    raise HTTPException(
                        status_code=413,
                        detail="File exceeds the 20 MB limit",
                    )

                destination.write(chunk)

    except Exception:
        file_path.unlink(missing_ok=True)
        raise

    finally:
        await file.close()

    material = {
        "file_id": file_id,
        "subject_id": str(subject_id),
        "filename": original_name,
        "stored_name": stored_name,
        "size": total_size,
        "content_type": file.content_type,
        "uploaded_at": datetime.now(timezone.utc).isoformat(),
        "category": category,
        "topics": [],
        "mapping_status": "waiting_syllabus" if category != "syllabus" else "not_applicable",
    }

    materials = load_materials(subject_folder)
    materials.append(material)
    save_materials(subject_folder, materials)

    if category in {"study", "pyq"}:
        background_tasks.add_task(_auto_map_file, str(subject_id), file_id)
    elif category == "syllabus":
        # Syllabus extraction is triggered by the frontend after upload.
        pass

    return {
        "message": "File uploaded successfully",
        **material,
    }


# ==========================================
# GET MATERIALS
# ==========================================

@app.get("/subjects/{subject_id}/materials")
def get_materials(
    subject_id: UUID,
    category: str | None = Query(default=None),
):
    if category is not None and category not in {
        "study",
        "pyq",
        "syllabus",
    }:
        raise HTTPException(400, "Invalid material category")

    subject_folder = UPLOAD_DIR / str(subject_id)

    if not subject_folder.exists():
        return {"materials": []}

    materials = load_materials(subject_folder)

    if category is not None:
        materials = [
            m
            for m in materials
            if m.get("category", "study") == category
        ]

    return {"materials": materials}


class TopicUpdateRequest(dict):
    pass


# ==========================================
# UPDATE MATERIAL TOPICS
# ==========================================

@app.put("/subjects/{subject_id}/materials/{file_id}/topics")
async def update_material_topics(
    subject_id: UUID,
    file_id: UUID,
    payload: dict,
):
    subject_folder = UPLOAD_DIR / str(subject_id)

    if not subject_folder.exists():
        raise HTTPException(404, "Subject not found")

    materials = load_materials(subject_folder)

    material = next(
        (
            item
            for item in materials
            if item.get("file_id") == str(file_id)
        ),
        None,
    )

    if not material:
        raise HTTPException(404, "Material not found")

    topics = payload.get("topics", [])

    if not isinstance(topics, list):
        raise HTTPException(
            400,
            "Topics must be a list of topic names",
        )

    cleaned_topics = [
        str(t).strip()
        for t in topics
        if str(t).strip()
    ]

    material["topics"] = cleaned_topics
    material["mapping_status"] = "manual"
    material["mapping_error"] = None
    save_materials(subject_folder, materials)

    return {
        "message": "Topics updated successfully",
        "file_id": str(file_id),
        "topics": cleaned_topics,
    }


# ==========================================
# DELETE MATERIAL
# ==========================================

@app.delete("/subjects/{subject_id}/materials/{file_id}")
def delete_material(subject_id: UUID, file_id: UUID):
    subject_folder = UPLOAD_DIR / str(subject_id)

    materials = load_materials(subject_folder)

    material = next(
        (
            item
            for item in materials
            if item["file_id"] == str(file_id)
        ),
        None,
    )

    if material is None:
        raise HTTPException(
            status_code=404,
            detail="Material not found",
        )

    stored_name = material["stored_name"]
    file_path = subject_folder / stored_name

    if file_path.exists():
        file_path.unlink()

    updated_materials = [
        item
        for item in materials
        if item["file_id"] != str(file_id)
    ]

    save_materials(subject_folder, updated_materials)

    return {
        "message": "Material deleted successfully",
        "file_id": str(file_id),
    }


# ==========================================
# VIEW MATERIAL
# ==========================================

@app.get("/subjects/{subject_id}/materials/{file_id}/file")
def view_material(subject_id: UUID, file_id: UUID):
    folder = UPLOAD_DIR / str(subject_id)

    material = next(
        (
            m
            for m in load_materials(folder)
            if m.get("file_id") == str(file_id)
        ),
        None,
    )

    if not material:
        raise HTTPException(404, "Material not found")

    stored = material.get("stored_name", "")

    if not stored or Path(stored).name != stored:
        raise HTTPException(400, "Invalid filename")

    file_path = folder / stored

    if not file_path.is_file():
        raise HTTPException(404, "File missing")

    return FileResponse(
        file_path,
        media_type=material.get("content_type")
        or "application/octet-stream",
        filename=material.get("filename") or stored,
    )


# ==========================================
# MIMO - ELEVENLABS CUSTOM VOICE
# ==========================================

class VoiceRequest(BaseModel):
    text: str
    language_code: str | None = None
    mixed_language: bool = False


@app.post("/ai/voice")
async def generate_mimo_voice(request: VoiceRequest):
    api_key = os.getenv("ELEVENLABS_API_KEY")
    voice_id, voice_payload = voice_options(
        request.text, request.language_code, request.mixed_language
    )

    if not api_key or not voice_id:
        raise HTTPException(
            status_code=500,
            detail="ElevenLabs credentials are missing",
        )

    if not request.text.strip():
        raise HTTPException(
            status_code=400,
            detail="Text cannot be empty",
        )

    voice_request_id = str(uuid4())
    logging.getLogger('uvicorn.error').info(
        'elevenlabs_request %s', json.dumps({
            'request_id': voice_request_id,
            'voice_id': voice_id,
            'requested_language': request.language_code,
            'mixed_language': request.mixed_language,
            **voice_payload,
        }, ensure_ascii=False),
    )
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            response = await client.post(
                f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}",
                headers={
                    "xi-api-key": api_key,
                    "Content-Type": "application/json",
                    "Accept": "audio/mpeg",
                },
                json=voice_payload,
            )
    except httpx.TimeoutException as err:
        logging.getLogger('uvicorn.error').warning('elevenlabs_timeout request_id=%s', voice_request_id)
        raise HTTPException(504, 'ElevenLabs voice request timed out. Try Replay voice.') from err
    except httpx.RequestError as err:
        logging.getLogger('uvicorn.error').warning('elevenlabs_connection_error request_id=%s type=%s', voice_request_id, type(err).__name__)
        raise HTTPException(503, 'Could not connect to ElevenLabs. Check the backend network connection and try Replay voice.') from err

    logging.getLogger('uvicorn.error').info(
        'elevenlabs_response %s', json.dumps({
            'request_id': voice_request_id, 'status': response.status_code,
        }),
    )
    if response.status_code != 200:
        reason = ''
        try:
            detail = response.json().get('detail', {})
            reason = detail.get('message', '') if isinstance(detail, dict) else detail
            reason = str(reason).replace(api_key, '[redacted]')[:400]
        except (ValueError, AttributeError):
            pass
        raise HTTPException(
            status_code=502,
            detail=f"ElevenLabs error ({response.status_code})" + (f": {reason}" if reason else ''),
        )

    return Response(
        content=response.content,
        media_type="audio/mpeg",
    )


# ==========================================
# MIMO - GEMINI SPEECH TO TEXT
# ==========================================

@app.post("/ai/transcribe")
async def transcribe_mimo_audio(
    file: UploadFile = File(...),
):
    api_key = os.getenv("GEMINI_API_KEY")

    if not api_key:
        raise HTTPException(
            status_code=500,
            detail="Gemini API key is missing",
        )

    mime_type = (file.content_type or "").split(";")[0]

    allowed_audio_types = {
        "audio/webm",
        "audio/ogg",
        "audio/mp4",
        "audio/wav",
        "audio/mpeg",
    }

    if mime_type not in allowed_audio_types:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported audio format: {mime_type}",
        )

    # Read at most 15 MB + 1 byte
    audio_bytes = await file.read(
        15 * 1024 * 1024 + 1
    )

    await file.close()

    if not audio_bytes:
        raise HTTPException(
            status_code=400,
            detail="Audio recording is empty",
        )

    if len(audio_bytes) > 15 * 1024 * 1024:
        raise HTTPException(
            status_code=413,
            detail="Audio recording exceeds 15 MB",
        )

    try:
        client = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(
                api_version="v1beta"
            ),
        )

        response = await run_in_threadpool(generate_with_recovery, client,
            model=os.getenv(
                "GEMINI_MODEL",
                "gemini-3.5-flash-lite",
            ),
            contents=[
                (
                    "Transcribe this student's spoken viva answer "
                    "accurately. Return only the transcript. "
                    "Preserve technical terminology and the "
                    "original spoken language. "
                    "If the speaker switches languages or mixes languages "
                    "such as Hindi and English (Hinglish), preserve that mix "
                    "without translating it into English. "
                    "Do not answer the question or add explanations."
                ),
                types.Part.from_bytes(
                    data=audio_bytes,
                    mime_type=mime_type,
                ),
            ],
        )

        transcript = (response.text or "").strip()

        if not transcript:
            raise HTTPException(
                status_code=422,
                detail="No speech could be transcribed",
            )

        return {
            "transcript": transcript,
        }

    except HTTPException:
        raise

    except Exception as exc:
        print("mimo transcription error:", exc)

        raise HTTPException(
            status_code=502,
            detail="Gemini audio transcription failed",
        )


from cloud_workspace import CloudWorkspaceMiddleware, cloud_router
app.include_router(cloud_router)
register_frontend(app)
app.add_middleware(CloudWorkspaceMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[x.strip() for x in os.getenv("FRONTEND_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if x.strip()],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["*"],
)
