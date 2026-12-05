import sys
from pathlib import Path
TRIPOSR_PATH = Path(__file__).resolve().parent / "tripoSR"
sys.path.insert(0, str(TRIPOSR_PATH))
import io
import re
import threading
from contextlib import asynccontextmanager

import cv2
import numpy as np
import trimesh
from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel

import routes_auth
import routes_models
import routes_projects
from db import init_db
from services import ApiError


@asynccontextmanager
async def lifespan(_app):
    init_db()
    yield


app = FastAPI(title="Vision Space", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(ApiError)
async def api_error_handler(_request: Request, exc: ApiError):
    return JSONResponse({"detail": exc.detail}, status_code=exc.status)


app.include_router(routes_auth.router)
app.include_router(routes_projects.router)
app.include_router(routes_models.router)
app.include_router(routes_models.files)


async def read_image(file: UploadFile):
    data = np.frombuffer(await file.read(), np.uint8)
    img = cv2.imdecode(data, cv2.IMREAD_COLOR) if data.size else None
    if img is None:
        raise HTTPException(400, "Not a readable image (use PNG or JPG)")
    scale = min(1.0, 1200 / max(img.shape[:2]))
    return cv2.resize(img, None, fx=scale, fy=scale) if scale < 1 else img


def detect_walls(img):
    """Return wall rectangles in pixels. Keeps long horizontal and vertical dark strokes."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    _, binary = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    length = max(15, max(gray.shape) // 30)
    rects = []
    for size in ((length, 1), (1, length)):
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, size)
        lines = cv2.morphologyEx(binary, cv2.MORPH_OPEN, kernel)
        contours, _ = cv2.findContours(lines, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for c in contours:
            x, y, w, h = cv2.boundingRect(c)
            horizontal = size[0] > 1
            long_side, short_side = (w, h) if horizontal else (h, w)
            # skip thick blobs and short pieces belonging to the other direction
            if long_side >= length and long_side > 2 * short_side:
                rects.append((x, y, w, h))
    return rects


@app.post("/api/floorplan")
async def floorplan(file: UploadFile = File(...), width_m: float = 10.0):
    if not 1 <= width_m <= 200:
        raise HTTPException(400, "Width must be between 1 and 200 metres")
    rects = detect_walls(await read_image(file))
    if not rects:
        raise HTTPException(422, "No walls found. Use a clean plan with dark, straight walls.")
    min_x = min(r[0] for r in rects)
    min_y = min(r[1] for r in rects)
    max_x = max(r[0] + r[2] for r in rects)
    max_y = max(r[1] + r[3] for r in rects)
    s = width_m / (max_x - min_x)  # metres per pixel
    cx, cy = (min_x + max_x) / 2, (min_y + max_y) / 2
    walls = [
        {"x": (x + w / 2 - cx) * s, "z": (y + h / 2 - cy) * s,
         "w": max(w * s, 0.1), "d": max(h * s, 0.1)}
        for x, y, w, h in rects
    ]
    return {"walls": walls, "width": width_m, "depth": (max_y - min_y) * s}


@app.post("/api/color")
async def color(file: UploadFile = File(...)):
    """Dominant furniture colour: k-means on the image centre, ignoring near-white background."""
    img = await read_image(file)
    h, w = img.shape[:2]
    crop = img[h // 6: h - h // 6, w // 6: w - w // 6]
    pixels = cv2.resize(crop, (80, 80), interpolation=cv2.INTER_AREA).reshape(-1, 3)
    foreground = pixels[pixels.min(axis=1) < 235]
    if len(foreground) >= 50:
        pixels = foreground
    criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 1.0)
    _, labels, centers = cv2.kmeans(np.float32(pixels), 3, None, criteria, 3, cv2.KMEANS_PP_CENTERS)
    b, g, r = centers[np.bincount(labels.ravel(), minlength=3).argmax()].astype(int)
    return {"color": f"#{r:02x}{g:02x}{b:02x}"}


class Wall(BaseModel):
    """Either the old axis-aligned form (x, z, w, d) or the resolved form
    (cx, cz, length, angle in radians about the Y axis, thickness, height, color)."""
    x: float | None = None
    z: float | None = None
    w: float | None = None
    d: float | None = None
    cx: float | None = None
    cz: float | None = None
    length: float | None = None
    angle: float = 0.0
    thickness: float | None = None
    height: float | None = None
    color: str | None = None


class Scene(BaseModel):
    walls: list[Wall]
    height: float = 2.8
    wall_color: str | None = None
    floor_width: float | None = None
    floor_depth: float | None = None
    floor_color: str | None = None


def _rgba(color: str | None):
    if color and re.fullmatch(r"#[0-9a-fA-F]{6}", color):
        return [int(color[i:i + 2], 16) for i in (1, 3, 5)] + [255]
    return None


def _wall_box(wall: Wall, default_height: float, default_color):
    if wall.cx is not None and wall.length is not None:
        cx, cz, length = wall.cx, wall.cz or 0.0, wall.length
        thickness = wall.thickness or 0.15
    elif None not in (wall.x, wall.z, wall.w, wall.d):
        cx, cz, length, thickness = wall.x, wall.z, wall.w, wall.d
    else:
        raise HTTPException(400, "Each wall needs x/z/w/d or cx/cz/length")
    height = wall.height or default_height
    box = trimesh.creation.box(extents=(max(length, 0.01), height, max(thickness, 0.01)))
    rgba = _rgba(wall.color) or default_color
    if rgba:
        box.visual.face_colors = rgba
    # three.js rotation.y = -angle, same right-handed rotation about +Y
    box.apply_transform(trimesh.transformations.rotation_matrix(-wall.angle, [0, 1, 0]))
    box.apply_translation((cx, height / 2, cz))
    return box


@app.post("/api/export")
def export(scene: Scene):
    """Export the room (walls at any angle, optional floor slab) as a GLB model using Trimesh.
    Furniture is exported by the browser, which already holds the exact placed models."""
    if not scene.walls:
        raise HTTPException(400, "No walls to export")
    default_color = _rgba(scene.wall_color)
    meshes = [_wall_box(w, scene.height, default_color) for w in scene.walls]
    if scene.floor_width and scene.floor_depth:
        slab = trimesh.creation.box(extents=(scene.floor_width, 0.05, scene.floor_depth))
        slab.apply_translation((0, -0.025, 0))
        if _rgba(scene.floor_color):
            slab.visual.face_colors = _rgba(scene.floor_color)
        meshes.append(slab)
    glb = trimesh.Scene(meshes).export(file_type="glb")
    return Response(glb, media_type="model/gltf-binary")


# ---------- Photo to 3D (TripoSR, optional) ----------
_tsr, _device, _rembg = None, "cpu", None
_gpu_lock = threading.Lock()  # one generation at a time on a 4 GB GPU


def get_tsr():
    global _tsr, _device, _rembg
    if _tsr is None:
        import torch
        import rembg
        from tsr.system import TSR
        model = TSR.from_pretrained("stabilityai/TripoSR", config_name="config.yaml", weight_name="model.ckpt")
        model.renderer.set_chunk_size(4096)  # smaller chunks = less VRAM
        _device = "cuda" if torch.cuda.is_available() else "cpu"
        model.to(_device)
        _rembg = rembg.new_session()
        _tsr = model
    return _tsr


def infer(image, resolution):
    import torch
    with torch.no_grad():
        codes = _tsr([image], device=_device)
        return _tsr.extract_mesh(codes, True, resolution=resolution)[0]


@app.post("/api/photo-to-3d")
def photo_to_3d(file: UploadFile = File(...), resolution: int = 128):  # plain def: runs in a threadpool
    global _device
    try:
        import torch
        from PIL import Image
        from tsr.utils import remove_background, resize_foreground
    except ImportError:
        raise HTTPException(501, "TripoSR is not installed on the server")
    try:
        photo = Image.open(io.BytesIO(file.file.read())).convert("RGB")
    except Exception:
        raise HTTPException(400, "Not a readable image (use PNG or JPG)")
    resolution = max(64, min(256, resolution))

    with _gpu_lock:
        tsr = get_tsr()
        # cut out the object, then composite on grey like TripoSR expects
        rgba = resize_foreground(remove_background(photo, _rembg), 0.85)
        a = np.array(rgba).astype(np.float32) / 255.0
        rgb = a[:, :, :3] * a[:, :, 3:4] + (1 - a[:, :, 3:4]) * 0.5
        image = Image.fromarray((rgb * 255).astype(np.uint8))
        try:
            mesh = infer(image, resolution)
        except torch.cuda.OutOfMemoryError:
            torch.cuda.empty_cache()
            tsr.to("cpu")  # slow but works; stays on CPU until restart
            _device = "cpu"
            mesh = infer(image, resolution)
    # TripoSR output is Z-up; convert to Y-up for three.js
    mesh.apply_transform(trimesh.transformations.rotation_matrix(-np.pi / 2, [1, 0, 0]))
    mesh.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, [0, 1, 0]))
    return Response(mesh.export(file_type="glb"), media_type="model/gltf-binary")
