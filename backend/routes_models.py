from fastapi import APIRouter, Depends, File, Form, UploadFile
from fastapi.responses import FileResponse

import services
from db import get_db
from routes_auth import current_user

router = APIRouter(prefix="/api/models", tags=["models"])
files = APIRouter(tags=["models"])


@router.post("")
def upload_model(
    file: UploadFile = File(...),
    label: str = Form(""),
    kind: str = Form("uploaded"),
    user=Depends(current_user),
    conn=Depends(get_db),
):
    """Store a GLB permanently under a unique name. Used for uploads and for TripoSR results."""
    content = file.file.read(services.MAX_MODEL_BYTES + 1)
    return services.save_model(conn, user["id"], label or (file.filename or "Model").rsplit(".", 1)[0], kind, content)


@router.get("")
def list_models(user=Depends(current_user), conn=Depends(get_db)):
    return services.list_models(conn, user["id"])


@router.post("/cleanup")
def cleanup(user=Depends(current_user), conn=Depends(get_db)):
    return services.cleanup_models(conn, user["id"])


@router.delete("/{model_id}")
def delete_model(model_id: str, force: bool = False, user=Depends(current_user), conn=Depends(get_db)):
    services.delete_model(conn, user["id"], model_id, force)
    return {"ok": True}


@files.get("/storage/models/{filename}")
def serve_model(filename: str):
    """Public by design: three.js loads models with a plain request, and the names are random UUIDs."""
    path = services.model_file(filename)
    if not path:
        raise services.ApiError(404, "Model not found")
    return FileResponse(path, media_type="model/gltf-binary",
                        headers={"Cache-Control": "public, max-age=31536000, immutable"})
