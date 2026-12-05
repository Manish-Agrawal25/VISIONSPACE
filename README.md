# Floor Plan to 3D

## 1. Models
Put sofa.glb, chair.glb, table.glb, bed.glb, wardrobe.glb in `frontend/public/models/`.

## 2. Backend (terminal 1)
    cd backend
    python -m venv .venv
    .venv\Scripts\activate        (Windows)   |   source .venv/bin/activate (Mac/Linux)
    pip install -r requirements.txt
    uvicorn main:app --reload --port 8000

## 3. Frontend (terminal 2)
    cd frontend
    npm install
    npm run dev
Open the URL Vite prints (http://localhost:5173). `/api` is proxied to port 8000.

## 4. Optional: photo to 3D (TripoSR)
Install in the same venv as the backend:
1. PyTorch with CUDA from pytorch.org
2. git clone https://github.com/VAST-AI-Research/TripoSR
   cd TripoSR && pip install -r requirements.txt
   pip install rembg onnxruntime
   (TripoSR's own folder must be importable: run `pip install -e .` there if `import tsr` fails, or start uvicorn from inside it with PYTHONPATH set.)
First use downloads ~1.7 GB of weights. If generated models lie on their side, adjust the two rotations at the end of `photo_to_3d` in `main.py`.
