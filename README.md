# VISIONSPACE

## Floor Plan to 3D

### 1. Models
Put sofa.glb, chair.glb, table.glb, bed.glb, wardrobe.glb in `frontend/public/models/`.

### 2. Backend (Terminal 1)
```powershell
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

### 3. Frontend (Terminal 2)
```powershell
cd frontend
npm install
npm run dev
```

Open the URL Vite prints (http://localhost:5173). `/api` is proxied to port 8000.

### 4. Optional: Photo to 3D (TripoSR)
Install in the same venv as the backend:
1. PyTorch with CUDA from pytorch.org
2. TripoSR dependencies
3. rembg and onnxruntime

First use downloads approximately 1.7 GB of model weights.

VISIONSPACE — Blueprint to 3D Environment Studio.
